-- =============================================================================
-- Visões e RPCs
--   * Visões com security_invoker: respeitam o RLS de quem consulta.
--   * RPCs SECURITY DEFINER verificam explicitamente o perfil e a rede do usuário.
-- =============================================================================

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
-- RPCs e funções de apoio
-- -----------------------------------------------------------------------------
-- =============================================================================
-- Views de consulta e funções RPC (operações controladas no backend)
-- =============================================================================
-- -----------------------------------------------------------------------------
-- Campos permitidos (whitelist) — nomes técnicos da planilha
-- -----------------------------------------------------------------------------
create or replace function private.professional_fields()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'profissional_cpf','profissional_nome','profissional_nome_social','profissional_dt_nascimento',
    'profissional_sexo','profissional_genero','profissional_raca_cor','profissional_quilombola',
    'profissional_nacionalidade','profissional_telefone','profissional_e_mail','co_nivel_escolaridade',
    'co_tipo_ensino_medio','natureza_instituicao_medio_profissional','profissional_co_uf_res',
    'profissional_co_municipio_res','profissional_ds_logradouro_res','profissional_nu_endereco_res',
    'profissional_bairro_res','profissional_cep_res','profissional_localizacao_geografica',
    'profissional_localizacao_diferenciada','profissional_deficiencia','co_tipo_formacao_academica',
    'co_area_conhecimento_formacao_academica','no_instituicao_ensino_formacao_academica',
    'natureza_instituicao_superior_profissional','ano_inicio_formacao_academica','ano_conclusao_formacao_academica'
  ]
$$;

create or replace function private.link_fields()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'co_entidade','co_tipo_vinculo','situacao_vinculo_profissional_rede','data_inicio_vinculo_profissional_rede',
    'data_fim_vinculo_profissional_rede','co_funcao','data_ingresso','data_fim','carga_horaria_semanal',
    'profissional_identificacao_instituicao'
  ]
$$;

create or replace function private.pick(j jsonb, keys text[])
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.k, t.v), '{}'::jsonb)
  from jsonb_each(coalesce(j, '{}'::jsonb)) as t(k, v)
  where t.k = any (keys) and t.v <> 'null'::jsonb and t.v <> '""'::jsonb
$$;

create or replace function private.validation_error(p_field text, p_message text, p_code text default '22023')
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = p_code, message = p_message,
    detail = jsonb_build_object(p_field, p_message)::text, hint = 'VALIDATION';
end $$;

create or replace function private.update_professional(p_id uuid, j jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  r public.professionals;
begin
  r := jsonb_populate_record(null::public.professionals, private.pick(j, private.professional_fields()));
  update public.professionals set
    profissional_cpf = r.profissional_cpf, profissional_nome = r.profissional_nome,
    profissional_nome_social = r.profissional_nome_social, profissional_dt_nascimento = r.profissional_dt_nascimento,
    profissional_sexo = r.profissional_sexo, profissional_genero = r.profissional_genero,
    profissional_raca_cor = r.profissional_raca_cor, profissional_quilombola = r.profissional_quilombola,
    profissional_nacionalidade = r.profissional_nacionalidade, profissional_telefone = r.profissional_telefone,
    profissional_e_mail = r.profissional_e_mail, co_nivel_escolaridade = r.co_nivel_escolaridade,
    co_tipo_ensino_medio = r.co_tipo_ensino_medio,
    natureza_instituicao_medio_profissional = r.natureza_instituicao_medio_profissional,
    profissional_co_uf_res = r.profissional_co_uf_res, profissional_co_municipio_res = r.profissional_co_municipio_res,
    profissional_ds_logradouro_res = r.profissional_ds_logradouro_res,
    profissional_nu_endereco_res = r.profissional_nu_endereco_res, profissional_bairro_res = r.profissional_bairro_res,
    profissional_cep_res = r.profissional_cep_res,
    profissional_localizacao_geografica = r.profissional_localizacao_geografica,
    profissional_localizacao_diferenciada = r.profissional_localizacao_diferenciada,
    profissional_deficiencia = r.profissional_deficiencia, co_tipo_formacao_academica = r.co_tipo_formacao_academica,
    co_area_conhecimento_formacao_academica = r.co_area_conhecimento_formacao_academica,
    no_instituicao_ensino_formacao_academica = r.no_instituicao_ensino_formacao_academica,
    natureza_instituicao_superior_profissional = r.natureza_instituicao_superior_profissional,
    ano_inicio_formacao_academica = r.ano_inicio_formacao_academica,
    ano_conclusao_formacao_academica = r.ano_conclusao_formacao_academica
  where id = p_id;
  if not found then
    raise exception 'Profissional não encontrado.' using errcode = 'P0002';
  end if;
end $$;

-- Insere ou atualiza (pela chave natural profissional + INEP + função + ingresso) um vínculo
create or replace function private.upsert_link(p_professional_id uuid, j jsonb, p_link_id uuid default null)
returns text language plpgsql set search_path = '' as $$
declare
  r public.professional_links;
  v_existing uuid;
begin
  r := jsonb_populate_record(null::public.professional_links, private.pick(j, private.link_fields()));
  if p_link_id is null then
    select l.id into v_existing from public.professional_links l
     where l.professional_id = p_professional_id
       and l.co_entidade = private.digits(r.co_entidade)
       and l.co_funcao = r.co_funcao
       and l.data_ingresso = r.data_ingresso;
  else
    v_existing := p_link_id;
  end if;

  if v_existing is null then
    insert into public.professional_links (
      professional_id, co_entidade, co_tipo_vinculo, situacao_vinculo_profissional_rede,
      data_inicio_vinculo_profissional_rede, data_fim_vinculo_profissional_rede, co_funcao,
      data_ingresso, data_fim, carga_horaria_semanal, profissional_identificacao_instituicao)
    values (
      p_professional_id, r.co_entidade, r.co_tipo_vinculo, r.situacao_vinculo_profissional_rede,
      r.data_inicio_vinculo_profissional_rede, r.data_fim_vinculo_profissional_rede, r.co_funcao,
      r.data_ingresso, r.data_fim, r.carga_horaria_semanal, r.profissional_identificacao_instituicao);
    return 'inserted';
  end if;

  update public.professional_links set
    co_entidade = r.co_entidade, co_tipo_vinculo = r.co_tipo_vinculo,
    situacao_vinculo_profissional_rede = r.situacao_vinculo_profissional_rede,
    data_inicio_vinculo_profissional_rede = r.data_inicio_vinculo_profissional_rede,
    data_fim_vinculo_profissional_rede = r.data_fim_vinculo_profissional_rede,
    co_funcao = r.co_funcao, data_ingresso = r.data_ingresso, data_fim = r.data_fim,
    carga_horaria_semanal = r.carga_horaria_semanal,
    profissional_identificacao_instituicao = r.profissional_identificacao_instituicao
  where id = v_existing and professional_id = p_professional_id;
  if not found then
    raise exception 'Vínculo não encontrado.' using errcode = 'P0002';
  end if;
  return 'updated';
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

-- -----------------------------------------------------------------------------
-- Exportação — 39 colunas na ordem oficial; uma linha por vínculo
-- -----------------------------------------------------------------------------
create or replace function public.export_professionals(p_filters jsonb default '{}'::jsonb, p_format text default 'xlsx')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_ent text := nullif(f ->> 'entidade', '');
  v_sit int := nullif(f ->> 'situacao', '')::int;
  v_tipo int := nullif(f ->> 'tipo_vinculo', '')::int;
  v_ativos boolean := coalesce((f ->> 'ativos')::boolean, false);
  rows jsonb;
  v_count int;
begin
  perform private.require_staff();
  if p_format not in ('xlsx', 'csv') then
    raise exception 'Formato inválido.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(r order by r ->> 'PROFISSIONAL_NOME', r ->> 'DATA_INGRESSO'), '[]'::jsonb) into rows
  from (
    select jsonb_build_object(
      'PROFISSIONAL_CPF', p.profissional_cpf,
      'PROFISSIONAL_NOME', p.profissional_nome,
      'PROFISSIONAL_NOME_SOCIAL', p.profissional_nome_social,
      'PROFISSIONAL_DT_NASCIMENTO', p.profissional_dt_nascimento,
      'PROFISSIONAL_SEXO', p.profissional_sexo,
      'PROFISSIONAL_GENERO', p.profissional_genero,
      'PROFISSIONAL_RACA_COR', p.profissional_raca_cor,
      'PROFISSIONAL_QUILOMBOLA', p.profissional_quilombola,
      'PROFISSIONAL_NACIONALIDADE', p.profissional_nacionalidade,
      'PROFISSIONAL_TELEFONE', p.profissional_telefone,
      'PROFISSIONAL_E_MAIL', p.profissional_e_mail,
      'CO_NIVEL_ESCOLARIDADE', p.co_nivel_escolaridade,
      'CO_TIPO_ENSINO_MEDIO', p.co_tipo_ensino_medio,
      'NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL', p.natureza_instituicao_medio_profissional,
      'PROFISSIONAL_CO_UF_RES', p.profissional_co_uf_res,
      'PROFISSIONAL_CO_MUNICIPIO_RES', p.profissional_co_municipio_res,
      'PROFISSIONAL_DS_LOGRADOURO_RES', p.profissional_ds_logradouro_res,
      'PROFISSIONAL_NU_ENDERECO_RES', p.profissional_nu_endereco_res,
      'PROFISSIONAL_BAIRRO_RES', p.profissional_bairro_res,
      'PROFISSIONAL_CEP_RES', p.profissional_cep_res,
      'PROFISSIONAL_LOCALIZACAO_GEOGRAFICA', p.profissional_localizacao_geografica,
      'PROFISSIONAL_LOCALIZACAO_DIFERENCIADA', p.profissional_localizacao_diferenciada,
      'PROFISSIONAL_DEFICIENCIA', array_to_string(p.profissional_deficiencia, ';'),
      'CO_TIPO_FORMACAO_ACADEMICA', p.co_tipo_formacao_academica,
      'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', p.co_area_conhecimento_formacao_academica,
      'NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA', p.no_instituicao_ensino_formacao_academica,
      'NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL', p.natureza_instituicao_superior_profissional,
      'ANO_INICIO_FORMACAO_ACADEMICA', p.ano_inicio_formacao_academica,
      'ANO_CONCLUSAO_FORMACAO_ACADEMICA', p.ano_conclusao_formacao_academica,
      'CO_ENTIDADE', l.co_entidade,
      'CO_TIPO_VINCULO', l.co_tipo_vinculo,
      'SITUACAO_VINCULO_PROFISSIONAL_REDE', l.situacao_vinculo_profissional_rede,
      'DATA_INICIO_VINCULO_PROFISSIONAL_REDE', l.data_inicio_vinculo_profissional_rede,
      'DATA_FIM_VINCULO_PROFISSIONAL_REDE', l.data_fim_vinculo_profissional_rede,
      'CO_FUNCAO', l.co_funcao,
      'DATA_INGRESSO', l.data_ingresso,
      'DATA_FIM', l.data_fim,
      'CARGA_HORARIA_SEMANAL', l.carga_horaria_semanal,
      'PROFISSIONAL_IDENTIFICACAO_INSTITUICAO', l.profissional_identificacao_instituicao
    ) as r
    from public.professionals p
    join private.filtered_professionals(f) fp(id) on fp.id = p.id
    left join public.professional_links l
      on l.professional_id = p.id
     and (v_ent is null or l.co_entidade = v_ent)
     and (v_sit is null or l.situacao_vinculo_profissional_rede = v_sit)
     and (v_tipo is null or l.co_tipo_vinculo = v_tipo)
     and (not v_ativos or l.situacao_vinculo_profissional_rede = 1)
  ) t;

  v_count := jsonb_array_length(rows);
  insert into public.audit_logs (user_id, user_email, action, entity, summary, new_data)
  values (auth.uid(), private.actor_email(), 'export', 'professionals',
          format('Exportação %s com %s linha(s)', upper(p_format), v_count),
          jsonb_build_object('filtros', f, 'formato', p_format, 'linhas', v_count));
  return rows;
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

-- -----------------------------------------------------------------------------
-- Registro de eventos (login, etc.)
-- -----------------------------------------------------------------------------
create or replace function public.log_event(p_action text, p_summary text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if p_action not in ('login') then
    raise exception 'Evento inválido.' using errcode = '22023';
  end if;
  insert into public.audit_logs (user_id, user_email, action, entity, summary)
  values (auth.uid(), private.actor_email(), p_action, 'auth', left(p_summary, 300));
end $$;

-- Vários códigos INEP no mesmo cadastro.
-- O formulário envia p_link como objeto (um vínculo) ou como lista de vínculos com os mesmos
-- dados, mudando apenas CO_ENTIDADE. Cada vínculo vira uma linha na planilha exportada.
create or replace function private.link_list(p_link jsonb)
returns setof jsonb language plpgsql immutable set search_path = '' as $$
declare
  n int;
begin
  if p_link is null then
    return;
  end if;
  if jsonb_typeof(p_link) = 'object' then
    return next p_link;
    return;
  end if;
  if jsonb_typeof(p_link) <> 'array' then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_link);
  if n = 0 then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  if n > 20 then
    perform private.validation_error('CO_ENTIDADE', 'Informe no máximo 20 códigos INEP por cadastro.', '22023');
  end if;
  if exists (select 1 from jsonb_array_elements(p_link) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  if (select count(distinct private.digits(e ->> 'co_entidade')) from jsonb_array_elements(p_link) e) < n then
    perform private.validation_error('CO_ENTIDADE', 'Há códigos INEP repetidos.', '22023');
  end if;
  return query select e from jsonb_array_elements(p_link) e;
end $$;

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
-- Privilégios de execução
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
