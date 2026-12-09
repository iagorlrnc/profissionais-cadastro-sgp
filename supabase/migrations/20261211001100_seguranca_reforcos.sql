-- =============================================================================
-- Reforços de segurança (auditoria de 09/12/2026)
--   A2  Autenticação em dois fatores (MFA) obrigatória: todo acesso do painel exige sessão aal2.
--   A1  Superadmin sem leitura direta de dados pessoais (cada stros, vínculos, importações);
--       continua com indicadores agregados e com a exportação oficial (registrada no histórico).
--   M4  Histórico sem dados pessoais: valores dos campos do profissional não são gravados nem exibidos.
--   M1/M2  Formulário público com limite de envios por conexão e por rede (contra robôs e
--       consulta em massa de CPFs).
--   M3  Municípios do IBGE: escrita só pelo superadmin.
--   M5  Retenção das planilhas importadas (remoção feita pela Edge Function purge-import-files).
--   M6  Operador exporta com CPF mascarado e sem contato/endereço.
--
-- ATENÇÃO: publique o frontend com a tela de verificação em duas etapas ANTES de aplicar esta
-- migração. Depois dela, sessões sem MFA (aal1) não acessam nenhum dado do painel.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- A2 — MFA obrigatório
-- -----------------------------------------------------------------------------
-- Sessão verificada com o segundo fator (claim "aal" do JWT emitido pelo Supabase Auth)
create or replace function private.mfa_ok()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

create or replace function public.current_staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select au.role from public.admin_users au
   where au.user_id = auth.uid() and au.active and private.mfa_ok()
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.mfa_ok() and exists (
    select 1 from public.admin_users au where au.user_id = auth.uid() and au.active)
$$;

create or replace function public.is_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.mfa_ok() and exists (
    select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role = 'superadmin')
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.mfa_ok() and exists (
    select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role in ('admin', 'superadmin'))
$$;

create or replace function public.current_network_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select au.network_id from public.admin_users au
   where au.user_id = auth.uid() and au.active and private.mfa_ok()
$$;

create or replace function public.can_access_network(p_network uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.mfa_ok() and exists (
    select 1 from public.admin_users au
     where au.user_id = auth.uid() and au.active
       and (au.role = 'superadmin' or au.network_id = p_network))
$$;

-- -----------------------------------------------------------------------------
-- A1 — Dados pessoais: somente a própria rede (o superadmin não lê cadastros pela API)
-- -----------------------------------------------------------------------------
drop policy if exists professionals_network_read on public.professionals;
drop policy if exists professionals_network_update on public.professionals;
drop policy if exists professionals_network_delete on public.professionals;
create policy professionals_network_read on public.professionals
  for select to authenticated using (network_id = (select public.current_network_id()));
create policy professionals_network_update on public.professionals
  for update to authenticated
  using (network_id = (select public.current_network_id()))
  with check (network_id = (select public.current_network_id()));
create policy professionals_network_delete on public.professionals
  for delete to authenticated using ((select public.is_admin()) and network_id = (select public.current_network_id()));

drop policy if exists links_network_read on public.professional_links;
drop policy if exists links_network_insert on public.professional_links;
drop policy if exists links_network_update on public.professional_links;
drop policy if exists links_network_delete on public.professional_links;
create policy links_network_read on public.professional_links
  for select to authenticated using (network_id = (select public.current_network_id()));
create policy links_network_insert on public.professional_links
  for insert to authenticated with check (network_id = (select public.current_network_id()));
create policy links_network_update on public.professional_links
  for update to authenticated
  using (network_id = (select public.current_network_id()))
  with check (network_id = (select public.current_network_id()));
create policy links_network_delete on public.professional_links
  for delete to authenticated using ((select public.is_admin()) and network_id = (select public.current_network_id()));

-- Edição de cadastro e de vínculos (save_professional com id, save_link): só a própria rede.
-- Antes aceitava o superadmin, que alteraria cadastros de qualquer rede sem poder lê-los.
create or replace function private.require_professional_access(p_id uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.professionals p
                  where p.id = p_id and p.network_id = public.current_network_id()) then
    raise exception 'Profissional não encontrado.' using errcode = 'P0002';
  end if;
end $$;

-- Importações guardam mensagens de erro por linha: só a própria rede
drop policy if exists import_history_network_read on public.import_history;
create policy import_history_network_read on public.import_history
  for select to authenticated using (
    (select public.is_staff()) and network_id = (select public.current_network_id()));

-- -----------------------------------------------------------------------------
-- M3 — Municípios do IBGE (tabela compartilhada por todas as redes): escrita só do superadmin
-- -----------------------------------------------------------------------------
drop policy if exists ibge_municipios_admin_insert on public.ibge_municipios;
drop policy if exists ibge_municipios_admin_update on public.ibge_municipios;
drop policy if exists ibge_municipios_admin_delete on public.ibge_municipios;
drop policy if exists ibge_municipios_superadmin_insert on public.ibge_municipios;
drop policy if exists ibge_municipios_superadmin_update on public.ibge_municipios;
drop policy if exists ibge_municipios_superadmin_delete on public.ibge_municipios;
create policy ibge_municipios_superadmin_insert on public.ibge_municipios
  for insert to authenticated with check ((select public.is_superadmin()));
create policy ibge_municipios_superadmin_update on public.ibge_municipios
  for update to authenticated using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
create policy ibge_municipios_superadmin_delete on public.ibge_municipios
  for delete to authenticated using ((select public.is_superadmin()));

-- -----------------------------------------------------------------------------
-- M4 — Histórico sem dados pessoais
-- -----------------------------------------------------------------------------
-- Mantém os nomes dos campos (o que mudou), mas não os valores de um cadastro de profissional
create or replace function private.redact_professional(j jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when j is null then null else (
    select coalesce(jsonb_object_agg(e.key,
      case when e.key in ('id', 'network_id', 'origem') then e.value else to_jsonb('[protegido]'::text) end), '{}'::jsonb)
    from jsonb_each(j) e) end
$$;

create or replace function private.protocolo(p_id text)
returns text language sql immutable set search_path = '' as $$
  select upper(substr(replace(coalesce(p_id, ''), '-', ''), 1, 10))
$$;

create or replace function private.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb;
  d_old jsonb := '{}'::jsonb;
  d_new jsonb := '{}'::jsonb;
  k text;
  v_row jsonb;
  v_action text;
  v_prof uuid;
  v_summary text;
  ignored text[] := array['created_at','updated_at','created_by','updated_by','synced_at'];
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old) - ignored; end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new) - ignored; end if;
  v_row := coalesce(v_new, v_old);

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if (v_new -> k) is distinct from (v_old -> k) then
        d_old := d_old || jsonb_build_object(k, v_old -> k);
        d_new := d_new || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if d_new = '{}'::jsonb then return null; end if;
    v_old := d_old || jsonb_build_object('id', v_row -> 'id');
    v_new := d_new;
  end if;

  -- Minimização: nenhum dado pessoal do profissional é gravado no histórico (nem o CPF mascarado)
  if tg_table_name = 'professionals' then
    v_old := private.redact_professional(v_old);
    v_new := private.redact_professional(v_new);
  end if;

  v_action := case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end;

  case tg_table_name
    when 'professionals' then
      v_prof := (v_row ->> 'id')::uuid;
      v_summary := case tg_op
        when 'INSERT' then 'Cadastro de profissional' || case when auth.uid() is null then ' (formulário público)' else '' end
        when 'UPDATE' then 'Alteração de dados do profissional'
        else 'Exclusão de profissional' end
        || ' (protocolo ' || private.protocolo(v_row ->> 'id') || ')';
    when 'professional_links' then
      v_prof := (v_row ->> 'professional_id')::uuid;
      v_summary := case tg_op when 'INSERT' then 'Inclusão de vínculo' when 'UPDATE' then 'Alteração de vínculo' else 'Exclusão de vínculo' end
        || ' (INEP ' || coalesce(v_row ->> 'co_entidade', '-') || ')';
    when 'admin_users' then
      v_action := 'permission';
      v_summary := case tg_op when 'INSERT' then 'Usuário administrativo criado' when 'UPDATE' then 'Perfil/permissão alterado' else 'Usuário administrativo removido' end
        || ': ' || coalesce(v_row ->> 'email', '');
    when 'system_settings' then
      v_action := 'settings';
      v_summary := 'Configuração alterada: ' || coalesce(v_row ->> 'key', '');
    when 'lookup_tables' then
      v_action := 'settings';
      v_summary := 'Tabela auxiliar (' || coalesce(v_row ->> 'domain', '') || ') código ' || coalesce(v_row ->> 'code', '')
        || case tg_op when 'INSERT' then ' incluído' when 'UPDATE' then ' alterado' else ' excluído' end;
    when 'institutions' then
      v_summary := case tg_op when 'INSERT' then 'Instituição registrada' when 'UPDATE' then 'Instituição alterada' else 'Instituição excluída' end
        || ' (INEP ' || coalesce(v_row ->> 'co_entidade', '-') || ')';
    else
      v_summary := tg_table_name;
  end case;

  insert into public.audit_logs (user_id, user_email, action, entity, entity_id, professional_id, summary, old_data, new_data)
  values (auth.uid(), private.actor_email(), v_action, tg_table_name, v_row ->> coalesce(nullif(tg_argv[0], ''), 'id'),
          v_prof, v_summary, v_old, v_new);
  return null;
end $$;

-- Leitura do histórico só por esta função: também protege os registros antigos (gravados antes
-- desta migração com nome e demais dados), sem alterá-los — o histórico continua imutável.
revoke select on public.audit_logs from authenticated;

create or replace function public.audit_log_page(
  p_action text default null, p_user text default null, p_from date default null, p_to date default null,
  p_offset int default 0, p_limit int default 25)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_user text := nullif(trim(coalesce(p_user, '')), '');
  v_total bigint;
  v_rows jsonb;
begin
  perform private.require_superadmin();
  select count(*) into v_total from public.audit_logs a
   where (p_action is null or p_action = '' or a.action = p_action)
     and (v_user is null or a.user_email ilike '%' || replace(replace(v_user, '%', ''), '_', '\_') || '%')
     and (p_from is null or a.created_at >= p_from)
     and (p_to is null or a.created_at < p_to + 1);

  select coalesce(jsonb_agg(r order by (r ->> 'id')::bigint desc), '[]'::jsonb) into v_rows from (
    select jsonb_build_object(
      'id', a.id, 'created_at', a.created_at, 'user_id', a.user_id, 'user_email', a.user_email,
      'action', a.action, 'entity', a.entity, 'entity_id', a.entity_id, 'professional_id', a.professional_id,
      'summary', case when a.entity = 'professionals' then regexp_replace(a.summary, ':.*$', '') else a.summary end,
      'old_data', case when a.entity = 'professionals' then private.redact_professional(a.old_data) else a.old_data end,
      'new_data', case when a.entity = 'professionals' then private.redact_professional(a.new_data) else a.new_data end) r
    from public.audit_logs a
    where (p_action is null or p_action = '' or a.action = p_action)
      and (v_user is null or a.user_email ilike '%' || replace(replace(v_user, '%', ''), '_', '\_') || '%')
      and (p_from is null or a.created_at >= p_from)
      and (p_to is null or a.created_at < p_to + 1)
    order by a.created_at desc, a.id desc
    offset v_offset limit v_limit) t;

  return jsonb_build_object('rows', v_rows, 'total', v_total);
end $$;

-- -----------------------------------------------------------------------------
-- M6 — Exportação: operador recebe CPF mascarado e sem contato/endereço
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private' and p.proname = 'export_professionals_rows') then
    alter function public.export_professionals(jsonb, text) rename to export_professionals_rows;
    alter function public.export_professionals_rows(jsonb, text) set schema private;
  end if;
end $$;
revoke all on function private.export_professionals_rows(jsonb, text) from public, anon, authenticated;

create or replace function public.export_professionals(p_filters jsonb default '{}'::jsonb, p_format text default 'xlsx')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rows jsonb := private.export_professionals_rows(p_filters, p_format);  -- valida o acesso e registra no histórico
begin
  if public.current_staff_role() = 'operador' then
    select coalesce(jsonb_agg(r || jsonb_build_object(
             'PROFISSIONAL_CPF', public.mask_cpf(r ->> 'PROFISSIONAL_CPF'),
             'PROFISSIONAL_TELEFONE', null, 'PROFISSIONAL_E_MAIL', null,
             'PROFISSIONAL_DS_LOGRADOURO_RES', null, 'PROFISSIONAL_NU_ENDERECO_RES', null,
             'PROFISSIONAL_BAIRRO_RES', null, 'PROFISSIONAL_CEP_RES', null) order by o), '[]'::jsonb)
      into rows
      from jsonb_array_elements(rows) with ordinality x(r, o);
  end if;
  return rows;
end $$;

-- -----------------------------------------------------------------------------
-- M1/M2 — Formulário público: limite de envios
-- -----------------------------------------------------------------------------
create table if not exists private.app_secrets (key text primary key, value text not null);
insert into private.app_secrets (key, value)
values ('client_hash_salt', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- Tentativas recentes (o IP não é guardado: apenas um hash com sal; apagadas após 2 dias)
create table if not exists private.public_form_attempts (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  network_id  uuid,
  client_hash text not null,
  outcome     text not null check (outcome in ('ok', 'duplicado', 'erro', 'bloqueado'))
);
create index if not exists public_form_attempts_client_idx on private.public_form_attempts (client_hash, created_at desc);
create index if not exists public_form_attempts_network_idx on private.public_form_attempts (network_id, created_at desc);
create index if not exists public_form_attempts_created_idx on private.public_form_attempts (created_at);

create or replace function private.client_hash()
returns text language plpgsql stable set search_path = '' as $$
declare
  h jsonb;
  ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    h := null;
  end;
  ip := coalesce(nullif(trim(h ->> 'cf-connecting-ip'), ''),
                 nullif(trim(split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1)), ''),
                 nullif(trim(h ->> 'x-real-ip'), ''),
                 'desconhecido');
  return encode(sha256(convert_to(ip || '|' || (select s.value from private.app_secrets s where s.key = 'client_hash_salt'), 'UTF8')), 'hex');
end $$;

-- A função anterior passa a ser o núcleo interno (não exposto)
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private' and p.proname = 'submit_public_registration_core') then
    alter function public.submit_public_registration(text, jsonb, jsonb) rename to submit_public_registration_core;
    alter function public.submit_public_registration_core(text, jsonb, jsonb) set schema private;
  end if;
end $$;
revoke all on function private.submit_public_registration_core(text, jsonb, jsonb) from public, anon, authenticated;

-- Os erros são DEVOLVIDOS (campo "error"), não lançados: assim a tentativa fica registrada
-- mesmo quando o envio é recusado, e o limite vale também para quem testa CPFs em sequência.
create or replace function public.submit_public_registration(p_rede text, p_professional jsonb, p_link jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_client text := private.client_hash();
  v_net uuid;
  v_res jsonb;
  v_outcome text;
  v_state text;
  v_msg text;
  v_detail text;
  v_hint text;
begin
  select n.id into v_net from public.networks n where n.sigla = lower(trim(coalesce(p_rede, ''))) and n.active;
  delete from private.public_form_attempts a where a.created_at < now() - interval '2 days';

  if (select count(*) from private.public_form_attempts a
       where a.client_hash = v_client and a.created_at > now() - interval '1 hour') >= 20
     or (select count(*) from private.public_form_attempts a
          where a.client_hash = v_client and a.outcome = 'duplicado' and a.created_at > now() - interval '1 hour') >= 5 then
    insert into private.public_form_attempts (network_id, client_hash, outcome) values (v_net, v_client, 'bloqueado');
    return jsonb_build_object('error', jsonb_build_object('code', 'P0001', 'hint', 'RATE_LIMIT', 'details', null,
      'message', 'Muitas tentativas de envio a partir desta conexão. Aguarde uma hora e tente novamente.'));
  end if;
  if v_net is not null and (select count(*) from private.public_form_attempts a
       where a.network_id = v_net and a.outcome <> 'bloqueado' and a.created_at > now() - interval '10 minutes') >= 600 then
    return jsonb_build_object('error', jsonb_build_object('code', 'P0001', 'hint', 'RATE_LIMIT', 'details', null,
      'message', 'O formulário está recebendo muitos envios neste momento. Tente novamente em alguns minutos.'));
  end if;

  begin
    v_res := private.submit_public_registration_core(p_rede, p_professional, p_link);
    v_outcome := 'ok';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    v_outcome := case when v_state = '23505' and coalesce(v_detail, '') like '%PROFISSIONAL_CPF%' then 'duplicado' else 'erro' end;
    -- Só mensagens previstas (validação, rede, formulário) chegam ao público; o resto vira genérico
    if not (coalesce(v_hint, '') = 'VALIDATION' or v_state in ('P0001', 'P0002') or left(v_state, 2) in ('22', '23')) then
      v_state := 'P0001'; v_msg := 'Não foi possível concluir o cadastro. Tente novamente.'; v_detail := null; v_hint := null;
    end if;
    v_res := jsonb_build_object('error', jsonb_build_object('code', v_state, 'message', v_msg, 'details', v_detail, 'hint', v_hint));
  end;

  insert into private.public_form_attempts (network_id, client_hash, outcome) values (v_net, v_client, v_outcome);
  return v_res;
end $$;

-- -----------------------------------------------------------------------------
-- M5 — Retenção das planilhas importadas
-- -----------------------------------------------------------------------------
alter table public.import_history add column if not exists arquivos_removidos_em timestamptz;
comment on column public.import_history.arquivos_removidos_em is
  'Quando a planilha enviada e a de inconsistências foram removidas pelo prazo de retenção.';

-- Chamada apenas pela Edge Function purge-import-files (service_role), depois de remover os arquivos
create or replace function public.mark_import_files_purged(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.import_history h
     set file_path = null, inconsistencias_path = null, arquivos_removidos_em = now()
   where h.id = any (coalesce(p_ids, '{}'))
     and (h.file_path is not null or h.inconsistencias_path is not null);
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.audit_logs (user_id, user_email, action, entity, summary, new_data)
    values (null, 'sistema', 'delete', 'import_history',
            format('Retenção: planilhas de %s importação(ões) removidas', n),
            jsonb_build_object('importacoes', n));
  end if;
  return n;
end $$;

-- -----------------------------------------------------------------------------
-- Eventos registrados pelo app: login e redefinição da verificação em duas etapas
-- -----------------------------------------------------------------------------
create or replace function public.log_event(p_action text, p_summary text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if p_action not in ('login', 'mfa_reset') then
    raise exception 'Evento inválido.' using errcode = '22023';
  end if;
  if p_action = 'mfa_reset' and not public.is_admin() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  insert into public.audit_logs (user_id, user_email, action, entity, summary)
  values (auth.uid(), private.actor_email(), case p_action when 'login' then 'login' else 'permission' end,
          'auth', left(p_summary, 300));
end $$;

-- -----------------------------------------------------------------------------
-- Privilégios de execução
-- -----------------------------------------------------------------------------
revoke all on function private.mfa_ok(), private.redact_professional(jsonb), private.protocolo(text),
  private.client_hash() from public, anon, authenticated;
revoke all on function public.audit_log_page(text, text, date, date, int, int) from public, anon;
grant execute on function public.audit_log_page(text, text, date, date, int, int) to authenticated;
revoke all on function public.export_professionals(jsonb, text) from public, anon;
grant execute on function public.export_professionals(jsonb, text) to authenticated;
revoke all on function public.submit_public_registration(text, jsonb, jsonb) from public;
grant execute on function public.submit_public_registration(text, jsonb, jsonb) to anon, authenticated;
revoke all on function public.mark_import_files_purged(uuid[]) from public, anon, authenticated;
grant execute on function public.mark_import_files_purged(uuid[]) to service_role;
