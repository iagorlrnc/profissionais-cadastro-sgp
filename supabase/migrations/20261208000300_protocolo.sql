-- Protocolo do cadastro: os 10 primeiros caracteres do identificador, em maiúsculas
-- (o mesmo valor exibido ao profissional ao finalizar o formulário público).
-- Coluna gerada: vale também para os cadastros já existentes e não pode ser alterada.

alter table public.professionals
  add column if not exists protocolo text
  generated always as (upper(substr(replace(id::text, '-', ''), 1, 10))) stored;

create index if not exists professionals_protocolo_idx on public.professionals (protocolo);

-- Visões: o protocolo é acrescentado ao final (exigência do CREATE OR REPLACE VIEW)
create or replace view public.professionals_overview with (security_invoker = true) as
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
  p.protocolo
from public.professionals p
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

create or replace view public.links_overview with (security_invoker = true) as
select
  l.*,
  p.profissional_nome,
  p.profissional_cpf,
  i.nome as instituicao_nome,
  tv.description as tipo_vinculo,
  sv.description as situacao_vinculo,
  fn.description as funcao,
  (l.situacao_vinculo_profissional_rede = 1) as ativo,
  p.protocolo
from public.professional_links l
join public.professionals p on p.id = l.professional_id
left join public.institutions i on i.id = l.institution_id
left join public.lookup_tables tv on tv.domain = 'tipo_vinculo' and tv.code = l.co_tipo_vinculo
left join public.lookup_tables sv on sv.domain = 'situacao_vinculo' and sv.code = l.situacao_vinculo_profissional_rede
left join public.lookup_tables fn on fn.domain = 'funcao' and fn.code = l.co_funcao;

revoke all on public.professionals_overview, public.links_overview from anon;

-- Busca compartilhada (exportação e estatísticas): aceita também o protocolo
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
begin
  return query
  select p.id from public.professionals p
  where (v_search is null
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
