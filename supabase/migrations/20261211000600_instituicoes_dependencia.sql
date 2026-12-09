-- =============================================================================
-- Instituições: dependência administrativa e importação por planilha
--   * Substitui o antigo "tipo" (escola/rede) pela dependência administrativa
--     (estadual ou municipal), conforme o modelo de cadastro de instituições.
--   * Valida o município (código IBGE de 7 dígitos, da UF da rede).
--   * Importação em lote de instituições (RPC import_institutions), com histórico
--     e auditoria; vínculos com o mesmo código INEP ficam associados à instituição.
--   * Filtro de profissionais pela dependência administrativa da instituição de lotação.
--     O município da instituição não interfere no município de residência do profissional.
--   * Reexecutável (if not exists / or replace): pode ser aplicada sobre uma versão anterior dela mesma.
-- =============================================================================

drop view if exists public.professionals_overview;
drop view if exists public.institutions_overview;

-- -----------------------------------------------------------------------------
-- Estrutura
-- -----------------------------------------------------------------------------
alter table public.institutions drop column if exists tipo;
alter table public.institutions add column if not exists dependencia_administrativa text
  check (dependencia_administrativa is null or dependencia_administrativa in ('estadual', 'municipal'));
comment on column public.institutions.dependencia_administrativa is
  'Dependência administrativa da instituição: estadual ou municipal (nulo quando registrada automaticamente por um vínculo).';
create index if not exists institutions_municipio_idx on public.institutions (network_id, co_municipio);

alter table public.import_history add column if not exists kind text not null default 'profissionais'
  check (kind in ('profissionais', 'instituicoes'));
comment on column public.import_history.kind is 'Tipo de planilha importada: profissionais ou instituicoes.';

-- -----------------------------------------------------------------------------
-- Validação das instituições
-- -----------------------------------------------------------------------------
create or replace function private.validate_institution()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e jsonb := '{}'::jsonb;
  v_uf smallint;
begin
  new.nome := nullif(regexp_replace(trim(coalesce(new.nome, '')), '\s+', ' ', 'g'), '');
  if new.nome is not null and length(new.nome) not between 2 and 255 then
    e := e || '{"NOME":"O nome da instituição deve ter entre 2 e 255 caracteres."}';
  end if;
  if new.co_municipio is not null then
    select n.uf_code into v_uf from public.networks n where n.id = new.network_id;
    if new.co_municipio not between 1000000 and 9999999 then
      e := e || '{"CO_MUNICIPIO":"O código IBGE do município deve conter 7 dígitos."}';
    elsif v_uf is not null and new.co_municipio / 100000 <> v_uf then
      e := e || '{"CO_MUNICIPIO":"O município informado não pertence à UF da rede de ensino."}';
    elsif exists (select 1 from public.ibge_municipios m where m.uf_code = v_uf)
      and not exists (select 1 from public.ibge_municipios m where m.code = new.co_municipio) then
      e := e || '{"CO_MUNICIPIO":"Código IBGE do município não encontrado."}';
    end if;
  end if;
  perform private.raise_validation(e);
  return new;
end $$;

drop trigger if exists institutions_validate on public.institutions;
create trigger institutions_validate before insert or update on public.institutions
  for each row execute function private.validate_institution();

-- Registro automático da instituição a partir do vínculo (sem o antigo "tipo")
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
    e := e || '{"CO_ENTIDADE":"O código INEP deve conter 8 dígitos."}';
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
    insert into public.institutions (co_entidade, network_id)
    values (new.co_entidade, new.network_id)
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
-- Visões
-- -----------------------------------------------------------------------------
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
  coalesce(agg.dependencias, '{}')   as dependencias,  -- estadual, municipal ou nao_informada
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
         count(*)::int as total,
         array_agg(distinct coalesce(i.dependencia_administrativa, 'nao_informada')) filter (where l.institution_id is not null) as dependencias
  from public.professional_links l
  left join public.institutions i on i.id = l.institution_id
  where l.professional_id = p.id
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

revoke all on public.professionals_overview, public.institutions_overview from anon;
grant select on public.professionals_overview, public.institutions_overview to authenticated;

-- -----------------------------------------------------------------------------
-- Filtro: dependência administrativa da instituição de lotação
-- -----------------------------------------------------------------------------
create or replace function private.filtered_professionals(f jsonb)
returns setof uuid language plpgsql stable set search_path = '' as $$
declare
  v_search text := nullif(trim(f ->> 'search'), '');
  v_digits text := private.digits(f ->> 'search');
  v_mun int := nullif(f ->> 'municipio', '')::int;
  v_ent text := nullif(f ->> 'entidade', '');
  v_dep text := nullif(f ->> 'dependencia', '');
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
    and (v_dep is null or exists (select 1 from public.professional_links l join public.institutions i on i.id = l.institution_id
                                    where l.professional_id = p.id
                                      and coalesce(i.dependencia_administrativa, 'nao_informada') = v_dep))
    and (v_sit is null or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.situacao_vinculo_profissional_rede = v_sit))
    and (v_tipo is null or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.co_tipo_vinculo = v_tipo))
    and (not v_ativos or exists (select 1 from public.professional_links l where l.professional_id = p.id and l.situacao_vinculo_profissional_rede = 1));
end $$;

-- -----------------------------------------------------------------------------
-- Importação de instituições (modelo "cadastro de instituição de ensino")
--   p_records: [{ "row": 4, "co_entidade": "17010535", "nome": "...",
--                 "co_municipio": 1700251, "dependencia": "estadual" }]
--   Insere ou atualiza pelo código INEP dentro da rede do usuário.
-- -----------------------------------------------------------------------------
create or replace function public.import_institutions(
  p_import_id uuid, p_file_name text, p_records jsonb,
  p_total_rows int default null, p_final boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_import uuid := p_import_id;
  v_net uuid;
  rec jsonb;
  v_id uuid;
  v_inep text;
  v_nome text;
  v_mun text;
  v_dep text;
  v_links int;
  c_ins int := 0; c_upd int := 0; c_links int := 0; c_fail int := 0;
  errs jsonb := '[]'::jsonb;
  v_detail text;
  v_hist public.import_history;
begin
  v_net := private.require_network();
  if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 1000 then
    raise exception 'Lote inválido (máximo de 1000 registros por lote).' using errcode = '22023';
  end if;

  if v_import is null then
    insert into public.import_history (user_id, user_email, file_name, mode, kind, total_rows, status, network_id)
    values (auth.uid(), private.actor_email(), left(coalesce(p_file_name, 'planilha.xlsx'), 255), 'update', 'instituicoes',
            coalesce(p_total_rows, 0), 'parcial', v_net)
    returning id into v_import;
  elsif not exists (select 1 from public.import_history h where h.id = v_import and h.user_id = auth.uid()
                      and h.network_id = v_net and h.kind = 'instituicoes') then
    raise exception 'Importação não encontrada.' using errcode = 'P0002';
  end if;

  for rec in select * from jsonb_array_elements(p_records) loop
    begin
      v_inep := private.digits(rec ->> 'co_entidade');
      v_nome := nullif(trim(rec ->> 'nome'), '');
      v_mun := private.digits(rec ->> 'co_municipio');
      v_dep := lower(nullif(trim(rec ->> 'dependencia'), ''));

      if v_inep is null or v_inep !~ '^[0-9]{8}$' then
        perform private.validation_error('CO_ENTIDADE', 'O código INEP deve conter 8 dígitos.');
      end if;
      if v_nome is null then
        perform private.validation_error('NOME', 'Informe o nome da instituição de ensino.');
      end if;
      if v_mun is null or v_mun !~ '^[0-9]{7}$' then
        perform private.validation_error('CO_MUNICIPIO', 'O código IBGE do município deve conter 7 dígitos.');
      end if;
      if v_dep is null or v_dep not in ('estadual', 'municipal') then
        perform private.validation_error('DEPENDENCIA', 'Informe a dependência administrativa: 1 (Estadual) ou 2 (Municipal).');
      end if;

      select i.id into v_id from public.institutions i where i.network_id = v_net and i.co_entidade = v_inep;
      if v_id is null then
        insert into public.institutions (co_entidade, nome, co_municipio, dependencia_administrativa, active, network_id)
        values (v_inep, v_nome, v_mun::int, v_dep, true, v_net)
        returning id into v_id;
        c_ins := c_ins + 1;
      else
        update public.institutions i set nome = v_nome, co_municipio = v_mun::int, dependencia_administrativa = v_dep
         where i.id = v_id;
        c_upd := c_upd + 1;
      end if;

      -- Vínculos já registrados com o mesmo código INEP passam a apontar para a instituição
      update public.professional_links l set institution_id = v_id
       where l.network_id = v_net and l.co_entidade = v_inep and l.institution_id is distinct from v_id;
      select count(distinct l.professional_id) into v_links from public.professional_links l where l.institution_id = v_id;
      c_links := c_links + v_links;
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail;
      c_fail := c_fail + 1;
      errs := errs || jsonb_build_array(jsonb_build_object(
        'rows', jsonb_build_array(rec -> 'row'), 'cpf', null, 'inep', v_inep, 'message', sqlerrm,
        'fields', case when v_detail like '{%' then v_detail::jsonb else null end));
    end;
  end loop;

  update public.import_history h set
    inserted = h.inserted + c_ins,
    updated = h.updated + c_upd,
    links_created = h.links_created + c_links,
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
            format('Importação de instituições "%s": %s nova(s), %s atualizada(s), %s com erro',
                   v_hist.file_name, v_hist.inserted, v_hist.updated, v_hist.failed),
            jsonb_build_object('arquivo', v_hist.file_name, 'tipo', 'instituicoes', 'linhas', v_hist.total_rows,
                               'inseridas', v_hist.inserted, 'atualizadas', v_hist.updated,
                               'profissionais_vinculados', v_hist.links_created, 'falhas', v_hist.failed),
            v_net);
  end if;

  return jsonb_build_object('import_id', v_import, 'inserted', c_ins, 'updated', c_upd, 'links_created', c_links,
                            'skipped', 0, 'failed', c_fail, 'errors', errs, 'status', v_hist.status);
end $$;

revoke execute on function public.import_institutions(uuid, text, jsonb, int, boolean) from public, anon;
grant execute on function public.import_institutions(uuid, text, jsonb, int, boolean) to authenticated;
