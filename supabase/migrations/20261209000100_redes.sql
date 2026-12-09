-- =============================================================================
-- Multi-rede: cada estado é uma rede de ensino isolada (subdomínio = sigla da UF)
--
--   * public.networks: redes cadastradas pelo superadmin (sgp.<domínio>).
--   * Profissionais, vínculos, instituições, importações e histórico pertencem a uma rede.
--   * admin_users: administradores/operadores vinculados a uma rede; o perfil "superadmin"
--     (sem rede) enxerga e administra todas.
--   * RLS + funções SECURITY DEFINER filtram sempre pela rede do usuário: nenhum usuário de
--     uma rede consegue ler ou alterar dados de outra.
--   * O formulário público informa a rede pela sigla do subdomínio (to, ma, sp...).
--   * Os dados existentes passam a pertencer à rede do Tocantins (TO).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Redes
-- -----------------------------------------------------------------------------
create table public.networks (
  id           uuid primary key default gen_random_uuid(),
  uf_code      smallint not null unique references public.ibge_ufs(code),
  sigla        text not null unique check (sigla ~ '^[a-z]{2}$'),
  nome         text not null check (length(trim(nome)) between 3 and 150),
  form_enabled boolean not null default true,
  form_notice  text check (form_notice is null or length(form_notice) <= 2000),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users(id) on delete set null
);

-- Rede inicial: Tocantins, com as configurações atuais do formulário
insert into public.networks (uf_code, sigla, nome, form_enabled, form_notice)
select 17, 'to', 'Rede de Ensino do Tocantins',
       coalesce((select (s.value #>> '{}')::boolean from public.system_settings s where s.key = 'public_form_enabled'), true),
       (select s.value #>> '{}' from public.system_settings s where s.key = 'public_form_notice');

-- -----------------------------------------------------------------------------
-- Perfis: superadmin (todas as redes) + admin/operador (uma rede)
-- -----------------------------------------------------------------------------
alter table public.admin_users add column network_id uuid references public.networks(id) on delete restrict;
update public.admin_users set network_id = (select id from public.networks where sigla = 'to');
alter table public.admin_users drop constraint admin_users_role_check;
alter table public.admin_users add constraint admin_users_role_check check (role in ('superadmin', 'admin', 'operador'));
alter table public.admin_users add constraint admin_users_network_check check ((role = 'superadmin') = (network_id is null));
create index admin_users_network_idx on public.admin_users (network_id);

create or replace function public.is_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role = 'superadmin')
$$;

create or replace function public.current_network_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select au.network_id from public.admin_users au where au.user_id = auth.uid() and au.active
$$;

-- Administrador da rede ou superadmin
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role in ('admin', 'superadmin'))
$$;

-- Acesso a uma rede: superadmin ou membro ativo da própria rede
create or replace function public.can_access_network(p_network uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au
                  where au.user_id = auth.uid() and au.active
                    and (au.role = 'superadmin' or au.network_id = p_network))
$$;

create or replace function private.require_superadmin()
returns void language plpgsql stable set search_path = '' as $$
begin
  if not public.is_superadmin() then
    raise exception 'Acesso restrito ao superadministrador.' using errcode = '42501';
  end if;
end $$;

-- Rede em que um cadastro/importação será gravado (o superadmin não opera cadastros)
create or replace function private.require_network()
returns uuid language plpgsql stable set search_path = '' as $$
declare
  v uuid := public.current_network_id();
begin
  perform private.require_staff();
  if v is null then
    raise exception 'Operação disponível apenas no painel da rede (consultor).' using errcode = '42501';
  end if;
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- Rede em profissionais, vínculos, instituições, importações e histórico
-- -----------------------------------------------------------------------------
alter table public.professionals add column network_id uuid references public.networks(id) on delete restrict;
alter table public.professional_links add column network_id uuid references public.networks(id) on delete restrict;
alter table public.institutions add column network_id uuid references public.networks(id) on delete restrict;
alter table public.import_history add column network_id uuid references public.networks(id) on delete restrict;
alter table public.audit_logs add column network_id uuid;

update public.professionals set network_id = (select id from public.networks where sigla = 'to');
update public.professional_links l set network_id = p.network_id from public.professionals p where p.id = l.professional_id;
update public.institutions set network_id = (select id from public.networks where sigla = 'to');
update public.import_history set network_id = (select id from public.networks where sigla = 'to');
alter table public.audit_logs disable trigger audit_logs_immutable;
update public.audit_logs set network_id = (select id from public.networks where sigla = 'to')
 where entity not in ('lookup_tables', 'system_settings');
alter table public.audit_logs enable trigger audit_logs_immutable;

alter table public.professionals alter column network_id set not null;
alter table public.professional_links alter column network_id set not null;
alter table public.institutions alter column network_id set not null;

-- CPF e INEP passam a ser únicos dentro da rede (o mesmo profissional pode atuar em outro estado,
-- e a consulta de duplicidade não revela cadastros de outras redes; 99999999 = "rede" em cada uma)
alter table public.professionals drop constraint professionals_profissional_cpf_key;
alter table public.professionals add constraint professionals_network_cpf_key unique (network_id, profissional_cpf);
alter table public.institutions drop constraint institutions_co_entidade_key;
alter table public.institutions add constraint institutions_network_entidade_key unique (network_id, co_entidade);

create index professionals_network_idx on public.professionals (network_id, created_at desc);
create index professional_links_network_idx on public.professional_links (network_id);
create index institutions_network_idx on public.institutions (network_id);
create index import_history_network_idx on public.import_history (network_id, created_at desc);
create index audit_logs_network_idx on public.audit_logs (network_id, created_at desc);

-- Atribui e protege a rede dos registros: ninguém grava em rede alheia nem muda a rede depois
create or replace function private.assign_network()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.network_id := old.network_id;
    return new;
  end if;
  if tg_table_name = 'professional_links' then
    select p.network_id into new.network_id from public.professionals p where p.id = new.professional_id;
  else
    new.network_id := coalesce(new.network_id, public.current_network_id());
  end if;
  if new.network_id is null then
    perform private.validation_error('NETWORK', 'Rede de ensino não identificada.');
  end if;
  if auth.uid() is not null and public.is_staff() and not public.can_access_network(new.network_id) then
    raise exception 'Acesso não autorizado a esta rede de ensino.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger professionals_assign_network before insert or update on public.professionals
  for each row execute function private.assign_network();
create trigger professional_links_assign_network before insert or update on public.professional_links
  for each row execute function private.assign_network();
create trigger institutions_assign_network before insert or update on public.institutions
  for each row execute function private.assign_network();

create or replace function private.import_history_network()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.network_id := coalesce(new.network_id, public.current_network_id());
  return new;
end $$;
create trigger import_history_network before insert on public.import_history
  for each row execute function private.import_history_network();

-- Histórico: rede do registro afetado (tabelas globais ficam sem rede = visíveis só ao superadmin)
create or replace function private.audit_network()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.network_id is null and new.entity not in ('lookup_tables', 'system_settings') then
    new.network_id := coalesce(
      case new.entity
        when 'professionals' then coalesce(
          (select p.network_id from public.professionals p where p.id::text = new.entity_id),
          (new.old_data ->> 'network_id')::uuid, (new.new_data ->> 'network_id')::uuid)
        when 'professional_links' then coalesce(
          (select l.network_id from public.professional_links l where l.id::text = new.entity_id),
          (new.old_data ->> 'network_id')::uuid, (new.new_data ->> 'network_id')::uuid)
        when 'institutions' then coalesce(
          (select i.network_id from public.institutions i where i.id::text = new.entity_id),
          (new.old_data ->> 'network_id')::uuid, (new.new_data ->> 'network_id')::uuid)
        when 'admin_users' then coalesce(
          (select au.network_id from public.admin_users au where au.user_id::text = new.entity_id),
          (new.old_data ->> 'network_id')::uuid, (new.new_data ->> 'network_id')::uuid)
        when 'networks' then (select n.id from public.networks n where n.id::text = new.entity_id)
        when 'import_history' then (select h.network_id from public.import_history h where h.id::text = new.entity_id)
      end,
      public.current_network_id());
  end if;
  return new;
end $$;
create trigger audit_logs_network before insert on public.audit_logs
  for each row execute function private.audit_network();

-- Instituição de lotação procurada/criada dentro da rede do profissional
create or replace function private.validate_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e jsonb := '{}'::jsonb;
  ins boolean := (tg_op = 'INSERT');
  v_birth date;
  v_inst uuid;
begin
  new.co_entidade := private.digits(new.co_entidade);
  new.profissional_identificacao_instituicao := private.digits(new.profissional_identificacao_instituicao);

  select p.profissional_dt_nascimento into v_birth from public.professionals p where p.id = new.professional_id;

  if new.co_entidade is null then
    e := e || '{"CO_ENTIDADE":"Campo obrigatório."}';
  elsif new.co_entidade !~ '^[0-9]{8}$' then
    e := e || '{"CO_ENTIDADE":"O código INEP deve conter 8 dígitos (use 99999999 para a rede)."}';
  end if;

  e := private.check_code(e, 'CO_TIPO_VINCULO', 'tipo_vinculo', new.co_tipo_vinculo, true,
         ins or new.co_tipo_vinculo is distinct from old.co_tipo_vinculo);
  e := private.check_code(e, 'SITUACAO_VINCULO_PROFISSIONAL_REDE', 'situacao_vinculo', new.situacao_vinculo_profissional_rede, true,
         ins or new.situacao_vinculo_profissional_rede is distinct from old.situacao_vinculo_profissional_rede);
  e := private.check_code(e, 'CO_FUNCAO', 'funcao', new.co_funcao, true,
         ins or new.co_funcao is distinct from old.co_funcao);

  if new.data_inicio_vinculo_profissional_rede is null then
    e := e || '{"DATA_INICIO_VINCULO_PROFISSIONAL_REDE":"Campo obrigatório."}';
  elsif new.data_inicio_vinculo_profissional_rede < date '1900-01-01'
     or (v_birth is not null and new.data_inicio_vinculo_profissional_rede <= v_birth) then
    e := e || '{"DATA_INICIO_VINCULO_PROFISSIONAL_REDE":"Data de início do vínculo inválida (deve ser posterior ao nascimento)."}';
  end if;
  if new.data_fim_vinculo_profissional_rede is not null and new.data_inicio_vinculo_profissional_rede is not null
     and new.data_fim_vinculo_profissional_rede < new.data_inicio_vinculo_profissional_rede then
    e := e || '{"DATA_FIM_VINCULO_PROFISSIONAL_REDE":"A data de fim não pode ser anterior à data de início do vínculo."}';
  end if;

  if new.data_ingresso is null then
    e := e || '{"DATA_INGRESSO":"Campo obrigatório."}';
  elsif new.data_ingresso < date '1900-01-01' or (v_birth is not null and new.data_ingresso <= v_birth) then
    e := e || '{"DATA_INGRESSO":"Data de ingresso na função inválida (deve ser posterior ao nascimento)."}';
  end if;
  if new.data_fim is not null and new.data_ingresso is not null and new.data_fim < new.data_ingresso then
    e := e || '{"DATA_FIM":"A data de fim não pode ser anterior à data de ingresso na função."}';
  end if;

  if new.carga_horaria_semanal is not null and (new.carga_horaria_semanal < 1 or new.carga_horaria_semanal > 168) then
    e := e || '{"CARGA_HORARIA_SEMANAL":"Informe a carga horária semanal em horas (1 a 168)."}';
  end if;
  if new.profissional_identificacao_instituicao is not null and length(new.profissional_identificacao_instituicao) > 30 then
    e := e || '{"PROFISSIONAL_IDENTIFICACAO_INSTITUICAO":"Use apenas números (até 30 dígitos)."}';
  end if;

  perform private.raise_validation(e);

  select i.id into v_inst from public.institutions i
   where i.co_entidade = new.co_entidade and i.network_id = new.network_id;
  if v_inst is null then
    insert into public.institutions (co_entidade, tipo, network_id)
    values (new.co_entidade, case when new.co_entidade = '99999999' then 'rede' else 'escola' end, new.network_id)
    returning id into v_inst;
  end if;
  new.institution_id := v_inst;

  if ins then
    new.created_at := now();
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.id := old.id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Redes: validação, proteção dos campos estruturais e auditoria
-- -----------------------------------------------------------------------------
create or replace function private.validate_network()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sigla text;
begin
  new.sigla := lower(trim(new.sigla));
  new.nome := private.clean_text(new.nome);
  new.form_notice := private.clean_text(new.form_notice);
  select lower(u.sigla) into v_sigla from public.ibge_ufs u where u.code = new.uf_code;
  if v_sigla is null or new.sigla is distinct from v_sigla then
    perform private.validation_error('sigla', 'A sigla da rede deve ser a sigla da UF selecionada.');
  end if;
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    if auth.uid() is not null and not public.is_superadmin()
       and (new.uf_code <> old.uf_code or new.sigla <> old.sigla or new.active <> old.active) then
      raise exception 'Apenas o superadministrador altera a UF, a sigla ou a situação da rede.' using errcode = '42501';
    end if;
  else
    new.created_at := now();
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger networks_validate before insert or update on public.networks
  for each row execute function private.validate_network();
create trigger networks_audit after insert or update or delete on public.networks
  for each row execute function private.audit_row();

-- Proteções de perfis por rede: ao menos um superadmin ativo na plataforma; na rede, o próprio
-- administrador não remove o último administrador (o superadmin pode)
create or replace function private.protect_admin_users()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  remaining int;
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then
      raise exception 'Não é permitido alterar o usuário vinculado ao perfil.' using errcode = '42501';
    end if;
    if auth.uid() is not null and old.user_id = auth.uid()
       and (new.role <> old.role or new.active <> old.active or new.network_id is distinct from old.network_id) then
      raise exception 'Você não pode alterar o próprio perfil de acesso ou desativar a própria conta.' using errcode = '42501';
    end if;
  end if;

  if old.role = 'superadmin' and old.active
     and (tg_op = 'DELETE' or new.role <> 'superadmin' or not new.active) then
    select count(*) into remaining from public.admin_users
      where role = 'superadmin' and active and user_id <> old.user_id;
    if remaining = 0 then
      raise exception 'A plataforma precisa manter ao menos um superadministrador ativo.' using errcode = '42501';
    end if;
  end if;

  if old.role = 'admin' and old.active and not public.is_superadmin()
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.active) then
    select count(*) into remaining from public.admin_users
      where role = 'admin' and active and user_id <> old.user_id and network_id = old.network_id;
    if remaining = 0 then
      raise exception 'A rede precisa manter ao menos um administrador ativo.' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- RLS por rede
-- -----------------------------------------------------------------------------
alter table public.networks enable row level security;

create policy networks_read on public.networks
  for select to anon, authenticated
  using (active or (select public.is_superadmin()) or id = (select public.current_network_id()));
create policy networks_superadmin_insert on public.networks
  for insert to authenticated with check ((select public.is_superadmin()));
create policy networks_update on public.networks
  for update to authenticated
  using ((select public.is_superadmin()) or (id = (select public.current_network_id()) and (select public.is_admin())))
  with check ((select public.is_superadmin()) or (id = (select public.current_network_id()) and (select public.is_admin())));
create policy networks_superadmin_delete on public.networks
  for delete to authenticated using ((select public.is_superadmin()));

-- Usuários administrativos
drop policy admin_users_read on public.admin_users;
drop policy admin_users_admin_insert on public.admin_users;
drop policy admin_users_admin_update on public.admin_users;
drop policy admin_users_admin_delete on public.admin_users;
create policy admin_users_read on public.admin_users
  for select to authenticated using (
    user_id = auth.uid() or (select public.is_superadmin())
    or ((select public.is_admin()) and network_id = (select public.current_network_id())));
create policy admin_users_insert on public.admin_users
  for insert to authenticated with check (
    (select public.is_superadmin())
    or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));
create policy admin_users_update on public.admin_users
  for update to authenticated
  using ((select public.is_superadmin())
         or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())))
  with check ((select public.is_superadmin())
         or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));
create policy admin_users_delete on public.admin_users
  for delete to authenticated using (
    (select public.is_superadmin())
    or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));

-- Domínios oficiais, municípios e configurações são da plataforma: somente o superadmin altera
drop policy lookup_tables_admin_insert on public.lookup_tables;
drop policy lookup_tables_admin_update on public.lookup_tables;
drop policy lookup_tables_admin_delete on public.lookup_tables;
create policy lookup_tables_superadmin_insert on public.lookup_tables
  for insert to authenticated with check ((select public.is_superadmin()));
create policy lookup_tables_superadmin_update on public.lookup_tables
  for update to authenticated using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
create policy lookup_tables_superadmin_delete on public.lookup_tables
  for delete to authenticated using ((select public.is_superadmin()));

drop policy settings_admin_insert on public.system_settings;
drop policy settings_admin_update on public.system_settings;
drop policy settings_admin_delete on public.system_settings;
create policy settings_superadmin_insert on public.system_settings
  for insert to authenticated with check ((select public.is_superadmin()));
create policy settings_superadmin_update on public.system_settings
  for update to authenticated using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
create policy settings_superadmin_delete on public.system_settings
  for delete to authenticated using ((select public.is_superadmin()));

-- Instituições
drop policy institutions_staff_read on public.institutions;
drop policy institutions_staff_insert on public.institutions;
drop policy institutions_staff_update on public.institutions;
drop policy institutions_admin_delete on public.institutions;
-- (o formulário público lê as instituições como anon; usuários autenticados veem só a própria rede)
create policy institutions_staff_read on public.institutions
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_staff_insert on public.institutions
  for insert to authenticated with check (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_staff_update on public.institutions
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_admin_delete on public.institutions
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- Profissionais
drop policy professionals_staff_read on public.professionals;
drop policy professionals_staff_insert on public.professionals;
drop policy professionals_staff_update on public.professionals;
drop policy professionals_admin_delete on public.professionals;
create policy professionals_network_read on public.professionals
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy professionals_network_insert on public.professionals
  for insert to authenticated with check (network_id = (select public.current_network_id()));
create policy professionals_network_update on public.professionals
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy professionals_network_delete on public.professionals
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- Vínculos
drop policy links_staff_read on public.professional_links;
drop policy links_staff_insert on public.professional_links;
drop policy links_staff_update on public.professional_links;
drop policy links_admin_delete on public.professional_links;
create policy links_network_read on public.professional_links
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_insert on public.professional_links
  for insert to authenticated with check (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_update on public.professional_links
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_delete on public.professional_links
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- Histórico e importações
drop policy audit_logs_staff_read on public.audit_logs;
drop policy import_history_staff_read on public.import_history;
create policy audit_logs_network_read on public.audit_logs
  for select to authenticated using (
    (select public.is_superadmin())
    or ((select public.is_staff()) and network_id = (select public.current_network_id())));
create policy import_history_network_read on public.import_history
  for select to authenticated using (
    (select public.is_superadmin())
    or ((select public.is_staff()) and network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- Visões (recriadas com a rede)
-- -----------------------------------------------------------------------------
drop view public.professionals_overview;
drop view public.links_overview;
drop view public.institutions_overview;

create view public.professionals_overview with (security_invoker = true) as
select
  p.id,
  p.profissional_cpf,
  p.profissional_nome,
  p.profissional_nome_social,
  p.profissional_telefone,
  p.profissional_e_mail,
  p.profissional_co_uf_res,
  p.profissional_co_municipio_res,
  coalesce(m.nome, p.profissional_co_municipio_res::text) as municipio_nome,
  p.co_nivel_escolaridade,
  esc.description as escolaridade,
  p.co_tipo_formacao_academica,
  tf.description  as formacao,
  p.origem,
  p.created_at,
  p.updated_at,
  coalesce(agg.entidades, '{}')      as entidades,
  coalesce(agg.tipos_vinculo, '{}')  as tipos_vinculo,
  coalesce(agg.situacoes, '{}')      as situacoes,
  coalesce(agg.total, 0)             as total_vinculos,
  coalesce(1 = any (agg.situacoes), false) as ativo,
  pl.co_entidade                     as entidade_principal,
  inst.nome                          as instituicao_principal,
  pl.co_tipo_vinculo,
  tv.description                     as tipo_vinculo,
  pl.situacao_vinculo_profissional_rede,
  sv.description                     as situacao_vinculo,
  p.protocolo,
  p.network_id,
  n.sigla                            as rede_sigla,
  n.nome                             as rede_nome
from public.professionals p
join public.networks n on n.id = p.network_id
left join lateral (
  select array_agg(distinct l.co_entidade::text) as entidades,
         array_agg(distinct l.co_tipo_vinculo) as tipos_vinculo,
         array_agg(distinct l.situacao_vinculo_profissional_rede) as situacoes,
         count(*)::int as total
  from public.professional_links l where l.professional_id = p.id
) agg on true
left join lateral (
  select l.* from public.professional_links l
  where l.professional_id = p.id
  order by (l.situacao_vinculo_profissional_rede = 1) desc, l.data_inicio_vinculo_profissional_rede desc, l.created_at desc
  limit 1
) pl on true
left join public.institutions inst on inst.id = pl.institution_id
left join public.ibge_municipios m on m.code = p.profissional_co_municipio_res
left join public.lookup_tables esc on esc.domain = 'nivel_escolaridade' and esc.code = p.co_nivel_escolaridade
left join public.lookup_tables tf  on tf.domain  = 'tipo_formacao_academica' and tf.code = p.co_tipo_formacao_academica
left join public.lookup_tables tv  on tv.domain  = 'tipo_vinculo' and tv.code = pl.co_tipo_vinculo
left join public.lookup_tables sv  on sv.domain  = 'situacao_vinculo' and sv.code = pl.situacao_vinculo_profissional_rede;

create view public.links_overview with (security_invoker = true) as
select
  l.*,
  p.profissional_nome,
  p.profissional_cpf,
  i.nome as instituicao_nome,
  tv.description as tipo_vinculo,
  sv.description as situacao_vinculo,
  fn.description as funcao,
  (l.situacao_vinculo_profissional_rede = 1) as ativo,
  p.protocolo,
  n.sigla as rede_sigla
from public.professional_links l
join public.professionals p on p.id = l.professional_id
join public.networks n on n.id = l.network_id
left join public.institutions i on i.id = l.institution_id
left join public.lookup_tables tv on tv.domain = 'tipo_vinculo' and tv.code = l.co_tipo_vinculo
left join public.lookup_tables sv on sv.domain = 'situacao_vinculo' and sv.code = l.situacao_vinculo_profissional_rede
left join public.lookup_tables fn on fn.domain = 'funcao' and fn.code = l.co_funcao;

create view public.institutions_overview with (security_invoker = true) as
select
  i.*,
  m.nome as municipio_nome,
  (select count(*) from public.professional_links l where l.institution_id = i.id)::int as total_vinculos,
  (select count(*) from public.professional_links l where l.institution_id = i.id
      and l.situacao_vinculo_profissional_rede = 1)::int as vinculos_ativos,
  n.sigla as rede_sigla
from public.institutions i
join public.networks n on n.id = i.network_id
left join public.ibge_municipios m on m.code = i.co_municipio
where (select public.is_superadmin()) or i.network_id = (select public.current_network_id());

revoke all on public.professionals_overview, public.links_overview, public.institutions_overview from anon;
grant select on public.professionals_overview, public.links_overview, public.institutions_overview to authenticated;

-- -----------------------------------------------------------------------------
-- RPCs com rede
-- -----------------------------------------------------------------------------
drop function private.insert_professional(jsonb, text);
create function private.insert_professional(j jsonb, p_origem text, p_network uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.professionals;
  v_id uuid;
begin
  r := jsonb_populate_record(null::public.professionals, private.pick(j, private.professional_fields()));
  insert into public.professionals (
    profissional_cpf, profissional_nome, profissional_nome_social, profissional_dt_nascimento,
    profissional_sexo, profissional_genero, profissional_raca_cor, profissional_quilombola,
    profissional_nacionalidade, profissional_telefone, profissional_e_mail, co_nivel_escolaridade,
    co_tipo_ensino_medio, natureza_instituicao_medio_profissional, profissional_co_uf_res,
    profissional_co_municipio_res, profissional_ds_logradouro_res, profissional_nu_endereco_res,
    profissional_bairro_res, profissional_cep_res, profissional_localizacao_geografica,
    profissional_localizacao_diferenciada, profissional_deficiencia, co_tipo_formacao_academica,
    co_area_conhecimento_formacao_academica, no_instituicao_ensino_formacao_academica,
    natureza_instituicao_superior_profissional, ano_inicio_formacao_academica, ano_conclusao_formacao_academica,
    origem, network_id)
  values (
    r.profissional_cpf, r.profissional_nome, r.profissional_nome_social, r.profissional_dt_nascimento,
    r.profissional_sexo, r.profissional_genero, r.profissional_raca_cor, r.profissional_quilombola,
    r.profissional_nacionalidade, r.profissional_telefone, r.profissional_e_mail, r.co_nivel_escolaridade,
    r.co_tipo_ensino_medio, r.natureza_instituicao_medio_profissional, r.profissional_co_uf_res,
    r.profissional_co_municipio_res, r.profissional_ds_logradouro_res, r.profissional_nu_endereco_res,
    r.profissional_bairro_res, r.profissional_cep_res, r.profissional_localizacao_geografica,
    r.profissional_localizacao_diferenciada, r.profissional_deficiencia, r.co_tipo_formacao_academica,
    r.co_area_conhecimento_formacao_academica, r.no_instituicao_ensino_formacao_academica,
    r.natureza_instituicao_superior_profissional, r.ano_inicio_formacao_academica, r.ano_conclusao_formacao_academica,
    p_origem, p_network)
  returning id into v_id;
  return v_id;
end $$;

-- Profissional acessível ao usuário (as funções SECURITY DEFINER não passam pela RLS)
create or replace function private.require_professional_access(p_id uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.professionals p where p.id = p_id and public.can_access_network(p.network_id)) then
    raise exception 'Profissional não encontrado.' using errcode = 'P0002';
  end if;
end $$;

-- Formulário público: a rede vem da sigla do subdomínio
drop function public.submit_public_registration(jsonb, jsonb);
create function public.submit_public_registration(p_rede text, p_professional jsonb, p_link jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_net public.networks;
  v_id uuid;
  v_cpf text;
  v_link jsonb;
begin
  select coalesce((s.value #>> '{}')::boolean, false) into v_enabled
    from public.system_settings s where s.key = 'public_form_enabled';
  select n.* into v_net from public.networks n where n.sigla = lower(trim(coalesce(p_rede, ''))) and n.active;
  if v_net.id is null then
    raise exception 'Rede de ensino não encontrada.' using errcode = 'P0002', hint = 'NETWORK_NOT_FOUND';
  end if;
  if not coalesce(v_enabled, false) or not v_net.form_enabled then
    raise exception 'O formulário de cadastro está temporariamente indisponível.' using errcode = 'P0001', hint = 'FORM_DISABLED';
  end if;
  if p_professional is null or jsonb_typeof(p_professional) <> 'object'
     or p_link is null or jsonb_typeof(p_link) not in ('object', 'array') then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  if length(p_professional::text) + length(p_link::text) > 60000 then
    raise exception 'Requisição muito grande.' using errcode = '22023';
  end if;

  v_cpf := private.digits(p_professional ->> 'profissional_cpf');
  if exists (select 1 from public.professionals p where p.profissional_cpf = v_cpf and p.network_id = v_net.id) then
    perform private.validation_error('PROFISSIONAL_CPF',
      'Este CPF já possui cadastro. Para atualizar seus dados, procure a secretaria de educação.', '23505');
  end if;

  v_id := private.insert_professional(p_professional, 'publico', v_net.id);
  for v_link in select * from private.link_list(p_link) loop
    perform private.upsert_link(v_id, v_link);
  end loop;

  return jsonb_build_object(
    'protocolo', upper(substr(replace(v_id::text, '-', ''), 1, 10)),
    'registrado_em', now(),
    'rede', v_net.nome);
exception
  when unique_violation then
    if sqlerrm like '%profissional_cpf%' or sqlerrm like '%professionals_network_cpf_key%' then
      perform private.validation_error('PROFISSIONAL_CPF',
        'Este CPF já possui cadastro. Para atualizar seus dados, procure a secretaria de educação.', '23505');
    end if;
    raise;
end $$;

create or replace function public.save_professional(p_id uuid, p_professional jsonb, p_link jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_cpf text := private.digits(p_professional ->> 'profissional_cpf');
  v_net uuid;
  v_link jsonb;
begin
  perform private.require_staff();
  if v_id is null then
    v_net := private.require_network();
  else
    perform private.require_professional_access(v_id);
    select p.network_id into v_net from public.professionals p where p.id = v_id;
  end if;
  if exists (select 1 from public.professionals p
              where p.profissional_cpf = v_cpf and p.network_id = v_net and p.id is distinct from p_id) then
    perform private.validation_error('PROFISSIONAL_CPF', 'Já existe um profissional cadastrado com este CPF.', '23505');
  end if;

  if v_id is null then
    v_id := private.insert_professional(p_professional, 'admin', v_net);
    if p_link is not null and jsonb_typeof(p_link) in ('object', 'array') then
      for v_link in select * from private.link_list(p_link) loop
        perform private.upsert_link(v_id, v_link);
      end loop;
    end if;
  else
    perform private.update_professional(v_id, p_professional);
  end if;
  return v_id;
end $$;

create or replace function public.save_link(p_professional_id uuid, p_link jsonb, p_link_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  perform private.require_professional_access(p_professional_id);
  if p_link_id is null and exists (
      select 1 from public.professional_links l
       where l.professional_id = p_professional_id
         and l.co_entidade = private.digits(p_link ->> 'co_entidade')
         and l.co_funcao = (p_link ->> 'co_funcao')::int
         and l.data_ingresso = (p_link ->> 'data_ingresso')::date) then
    perform private.validation_error('CO_FUNCAO', 'Este profissional já possui vínculo nesta instituição, função e data de ingresso.', '23505');
  end if;
  perform private.upsert_link(p_professional_id, p_link, p_link_id);
exception
  when unique_violation then
    perform private.validation_error('CO_FUNCAO', 'Este profissional já possui vínculo nesta instituição, função e data de ingresso.', '23505');
end $$;

-- Filtros compartilhados: sempre limitados às redes acessíveis; superadmin pode filtrar por "rede"
create or replace function private.filtered_professionals(f jsonb)
returns setof uuid language plpgsql stable set search_path = '' as $$
declare
  v_search text := nullif(trim(f ->> 'search'), '');
  v_digits text := private.digits(f ->> 'search');
  v_mun int := nullif(f ->> 'municipio', '')::int;
  v_ent text := nullif(f ->> 'entidade', '');
  v_esc int := nullif(f ->> 'escolaridade', '')::int;
  v_sit int := nullif(f ->> 'situacao', '')::int;
  v_tipo int := nullif(f ->> 'tipo_vinculo', '')::int;
  v_ativos boolean := coalesce((f ->> 'ativos')::boolean, false);
  v_from date := nullif(f ->> 'created_from', '')::date;
  v_to date := nullif(f ->> 'created_to', '')::date;
  v_rede uuid := nullif(f ->> 'rede', '')::uuid;
  v_super boolean := public.is_superadmin();
  v_mine uuid := public.current_network_id();
begin
  if not v_super and v_mine is null then
    return;
  end if;
  return query
  select p.id from public.professionals p
  where (v_super or p.network_id = v_mine)
    and (v_rede is null or p.network_id = v_rede)
    and (v_search is null
         or (v_digits is not null and length(v_digits) >= 3 and v_search ~ '^[0-9.\- ]+$' and p.profissional_cpf like v_digits || '%')
         or (v_search ~* '^[0-9a-f]{10}$' and p.protocolo = upper(v_search))
         or p.profissional_nome ilike '%' || v_search || '%'
         or p.profissional_nome_social ilike '%' || v_search || '%')
    and (v_mun is null or p.profissional_co_municipio_res = v_mun)
    and (v_esc is null or p.co_nivel_escolaridade = v_esc)
    and (v_from is null or p.created_at >= v_from)
    and (v_to is null or p.created_at < v_to + 1)
    and (v_ent is null or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.co_entidade = v_ent))
    and (v_sit is null or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.situacao_vinculo_profissional_rede = v_sit))
    and (v_tipo is null or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.co_tipo_vinculo = v_tipo))
    and (not v_ativos or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.situacao_vinculo_profissional_rede = 1));
end $$;

create or replace function public.professional_stats(p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_ent text := nullif(f ->> 'entidade', '');
  v_sit int := nullif(f ->> 'situacao', '')::int;
  v_tipo int := nullif(f ->> 'tipo_vinculo', '')::int;
  v_from date := nullif(f ->> 'created_from', '')::date;
  v_to date := nullif(f ->> 'created_to', '')::date;
  v_rede uuid := nullif(f ->> 'rede', '')::uuid;
  v_super boolean;
  v_mine uuid;
  v_start date;
  v_end date;
  result jsonb;
begin
  perform private.require_staff();
  v_super := public.is_superadmin();
  v_mine := public.current_network_id();

  v_end := date_trunc('month', coalesce(v_to, current_date))::date;
  v_start := date_trunc('month', coalesce(v_from, (v_end - interval '11 months')::date))::date;
  if v_start < (v_end - interval '35 months')::date then
    v_start := (v_end - interval '35 months')::date;
  end if;

  with ids as materialized (
    select x as id from private.filtered_professionals(f) x
  ),
  p as materialized (
    select pr.* from public.professionals pr join ids s on s.id = pr.id
  ),
  l as materialized (
    select ln.* from public.professional_links ln join ids s on s.id = ln.professional_id
    where (v_ent is null or ln.co_entidade = v_ent)
      and (v_sit is null or ln.situacao_vinculo_profissional_rede = v_sit)
      and (v_tipo is null or ln.co_tipo_vinculo = v_tipo)
  ),
  lk as (select domain, code, description from public.lookup_tables)
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'profissionais', (select count(*) from p),
      'ativos', (select count(*) from p where exists (
          select 1 from public.professional_links x where x.professional_id = p.id and x.situacao_vinculo_profissional_rede = 1)),
      'vinculos', (select count(*) from l),
      'instituicoes', (select count(*) from public.institutions i
                        where i.active and (v_super or i.network_id = v_mine) and (v_rede is null or i.network_id = v_rede)),
      'cadastros_mes', (select count(*) from p where p.created_at >= date_trunc('month', now())),
      'redes', (select count(distinct p.network_id) from p)
    ),
    'por_rede', (select coalesce(jsonb_agg(jsonb_build_object('code', n.sigla, 'label', n.nome, 'total', g.total) order by g.total desc), '[]')
                 from (select network_id, count(*) total from p group by 1) g
                 join public.networks n on n.id = g.network_id),
    'por_sexo', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select profissional_sexo code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'sexo' and lk.code = g.code),
    'por_genero', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Não informado'), 'total', g.total) order by g.total desc), '[]')
                 from (select profissional_genero code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'genero' and lk.code = g.code),
    'por_raca_cor', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.code), '[]')
                 from (select profissional_raca_cor code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'raca_cor' and lk.code = g.code),
    'por_escolaridade', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.code), '[]')
                 from (select co_nivel_escolaridade code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'nivel_escolaridade' and lk.code = g.code),
    'por_tipo_formacao', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select co_tipo_formacao_academica code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'tipo_formacao_academica' and lk.code = g.code),
    'por_area_conhecimento', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select co_area_conhecimento_formacao_academica code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'area_conhecimento' and lk.code = g.code),
    'por_deficiencia', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select d code, count(*) total from p, unnest(p.profissional_deficiencia) d group by 1) g
                 left join lk on lk.domain = 'deficiencia' and lk.code = g.code),
    'por_localizacao', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Não informado'), 'total', g.total) order by g.total desc), '[]')
                 from (select profissional_localizacao_geografica code, count(*) total from p group by 1) g
                 left join lk on lk.domain = 'localizacao_geografica' and lk.code = g.code),
    'por_tipo_vinculo', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select co_tipo_vinculo code, count(distinct professional_id) total from l group by 1) g
                 left join lk on lk.domain = 'tipo_vinculo' and lk.code = g.code),
    'por_situacao', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select situacao_vinculo_profissional_rede code, count(distinct professional_id) total from l group by 1) g
                 left join lk on lk.domain = 'situacao_vinculo' and lk.code = g.code),
    'por_funcao', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(lk.description, 'Código ' || g.code), 'total', g.total) order by g.total desc), '[]')
                 from (select co_funcao code, count(distinct professional_id) total from l group by 1) g
                 left join lk on lk.domain = 'funcao' and lk.code = g.code),
    'por_municipio', (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'label', coalesce(m.nome, g.code::text), 'total', g.total) order by g.total desc), '[]')
                 from (select profissional_co_municipio_res code, count(*) total from p group by 1 order by 2 desc limit 15) g
                 left join public.ibge_municipios m on m.code = g.code),
    'por_instituicao', (select coalesce(jsonb_agg(jsonb_build_object('code', i.co_entidade, 'label', coalesce(i.nome, 'INEP ' || i.co_entidade), 'total', g.total) order by g.total desc), '[]')
                 from (select institution_id, count(distinct professional_id) total from l group by 1 order by 2 desc limit 15) g
                 join public.institutions i on i.id = g.institution_id),
    'por_faixa_etaria', (select coalesce(jsonb_agg(jsonb_build_object('code', g.ord, 'label', g.faixa, 'total', g.total) order by g.ord), '[]')
                 from (select case when a < 25 then 1 when a < 35 then 2 when a < 45 then 3 when a < 55 then 4 when a < 65 then 5 else 6 end ord,
                              case when a < 25 then 'Até 24 anos' when a < 35 then '25 a 34 anos' when a < 45 then '35 a 44 anos'
                                   when a < 55 then '45 a 54 anos' when a < 65 then '55 a 64 anos' else '65 anos ou mais' end faixa,
                              count(*) total
                       from (select extract(year from age(current_date, p.profissional_dt_nascimento))::int a from p) x
                       group by 1, 2) g),
    'por_mes', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(ms.m, 'YYYY-MM'), 'total',
                    (select count(*) from p where date_trunc('month', p.created_at) = ms.m)) order by ms.m), '[]')
                 from generate_series(v_start::timestamp, v_end::timestamp, interval '1 month') as ms(m))
  ) into result;

  return result;
end $$;

create or replace function public.import_professionals(
  p_import_id uuid, p_file_name text, p_mode text, p_records jsonb,
  p_total_rows int default null, p_final boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_import uuid := p_import_id;
  v_net uuid;
  rec jsonb;
  lnk jsonb;
  v_prof uuid;
  v_cpf text;
  v_res text;
  c_ins int := 0; c_upd int := 0; c_links int := 0; c_skip int := 0; c_fail int := 0;
  errs jsonb := '[]'::jsonb;
  v_detail text;
  v_hist public.import_history;
begin
  v_net := private.require_network();
  if p_mode not in ('skip', 'update') then
    raise exception 'Modo de importação inválido.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 1000 then
    raise exception 'Lote inválido (máximo de 1000 registros por lote).' using errcode = '22023';
  end if;

  if v_import is null then
    insert into public.import_history (user_id, user_email, file_name, mode, total_rows, status, network_id)
    values (auth.uid(), private.actor_email(), left(coalesce(p_file_name, 'planilha.xlsx'), 255), p_mode, coalesce(p_total_rows, 0), 'parcial', v_net)
    returning id into v_import;
  elsif not exists (select 1 from public.import_history h where h.id = v_import and h.user_id = auth.uid() and h.network_id = v_net) then
    raise exception 'Importação não encontrada.' using errcode = 'P0002';
  end if;

  for rec in select * from jsonb_array_elements(p_records) loop
    begin
      v_cpf := private.digits(rec #>> '{professional,profissional_cpf}');
      v_prof := null;
      select p.id into v_prof from public.professionals p where p.profissional_cpf = v_cpf and p.network_id = v_net;

      if v_prof is not null and p_mode = 'skip' then
        c_skip := c_skip + 1;
        continue;
      end if;

      if v_prof is null then
        v_prof := private.insert_professional(rec -> 'professional', 'importacao', v_net);
        c_ins := c_ins + 1;
      else
        perform private.update_professional(v_prof, rec -> 'professional');
        c_upd := c_upd + 1;
      end if;

      for lnk in select * from jsonb_array_elements(coalesce(rec -> 'links', '[]'::jsonb)) loop
        v_res := private.upsert_link(v_prof, lnk -> 'data');
        if v_res = 'inserted' then c_links := c_links + 1; end if;
      end loop;
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail;
      c_fail := c_fail + 1;
      errs := errs || jsonb_build_array(jsonb_build_object(
        'rows', rec -> 'rows', 'cpf', public.mask_cpf(v_cpf), 'message', sqlerrm,
        'fields', case when v_detail like '{%' then v_detail::jsonb else null end));
    end;
  end loop;

  update public.import_history h set
    inserted = h.inserted + c_ins,
    updated = h.updated + c_upd,
    links_created = h.links_created + c_links,
    skipped = h.skipped + c_skip,
    failed = h.failed + c_fail,
    errors = h.errors || errs,
    total_rows = coalesce(p_total_rows, h.total_rows),
    status = case when not p_final then 'parcial'
                  when h.failed + c_fail = 0 then 'concluida'
                  when h.inserted + c_ins + h.updated + c_upd = 0 then 'falhou'
                  else 'parcial' end
  where h.id = v_import
  returning * into v_hist;

  if p_final then
    insert into public.audit_logs (user_id, user_email, action, entity, entity_id, summary, new_data, network_id)
    values (auth.uid(), private.actor_email(), 'import', 'import_history', v_import::text,
            format('Importação de planilha "%s": %s novo(s), %s atualizado(s), %s ignorado(s), %s com erro',
                   v_hist.file_name, v_hist.inserted, v_hist.updated, v_hist.skipped, v_hist.failed),
            jsonb_build_object('arquivo', v_hist.file_name, 'modo', v_hist.mode, 'linhas', v_hist.total_rows,
                               'inseridos', v_hist.inserted, 'atualizados', v_hist.updated,
                               'vinculos', v_hist.links_created, 'ignorados', v_hist.skipped, 'falhas', v_hist.failed),
            v_net);
  end if;

  return jsonb_build_object('import_id', v_import, 'inserted', c_ins, 'updated', c_upd, 'links_created', c_links,
                            'skipped', c_skip, 'failed', c_fail, 'errors', errs, 'status', v_hist.status);
end $$;

create or replace function public.existing_cpfs(p_cpfs text[])
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.profissional_cpf::text), '{}')
  from public.professionals p
  where public.is_staff() and p.network_id = public.current_network_id()
    and p.profissional_cpf = any (p_cpfs)
$$;

-- Resumo por rede (painel do superadmin)
create or replace function public.network_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_superadmin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'sigla', n.sigla, 'nome', n.nome, 'uf_code', n.uf_code, 'uf_nome', u.nome,
      'active', n.active, 'form_enabled', n.form_enabled, 'created_at', n.created_at,
      'profissionais', (select count(*) from public.professionals p where p.network_id = n.id),
      'vinculos', (select count(*) from public.professional_links l where l.network_id = n.id),
      'ativos', (select count(distinct l.professional_id) from public.professional_links l
                  where l.network_id = n.id and l.situacao_vinculo_profissional_rede = 1),
      'usuarios', (select count(*) from public.admin_users au where au.network_id = n.id and au.active),
      'ultimo_cadastro', (select max(p.created_at) from public.professionals p where p.network_id = n.id)
    ) order by n.sigla), '[]'::jsonb)
    from public.networks n join public.ibge_ufs u on u.code = n.uf_code);
end $$;

-- -----------------------------------------------------------------------------
-- Privilégios
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.current_staff_role(), public.is_staff(), public.is_admin(),
  public.is_superadmin(), public.current_network_id(), public.can_access_network(uuid) to anon, authenticated;
grant execute on function public.is_valid_cpf(text), public.mask_cpf(text) to anon, authenticated;
grant execute on function public.submit_public_registration(text, jsonb, jsonb) to anon, authenticated;
grant execute on function
  public.save_professional(uuid, jsonb, jsonb),
  public.save_link(uuid, jsonb, uuid),
  public.professional_stats(jsonb),
  public.export_professionals(jsonb, text),
  public.import_professionals(uuid, text, text, jsonb, int, boolean),
  public.existing_cpfs(text[]),
  public.log_event(text, text),
  public.network_summary()
to authenticated;
grant select on public.networks to anon, authenticated;
grant insert, update, delete on public.networks to authenticated;
