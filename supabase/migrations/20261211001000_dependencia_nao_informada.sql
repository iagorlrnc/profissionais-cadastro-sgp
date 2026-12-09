-- Importação de instituições: dependência administrativa 0 (Não informada) é aceita e a instituição
-- fica registrada sem dependência ("Não informada" nos filtros). Só a célula vazia é recusada.
-- Reexecutável.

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
      -- 0 - Não informada: a instituição é registrada sem dependência (vazio continua recusado)

      if v_inep is null or v_inep !~ '^[0-9]{8}$' then
        perform private.validation_error('CO_ENTIDADE', 'O código INEP deve conter 8 dígitos.');
      end if;
      if v_nome is null then
        perform private.validation_error('NOME', 'Informe o nome da instituição de ensino.');
      end if;
      if v_mun is null or v_mun !~ '^[0-9]{7}$' then
        perform private.validation_error('CO_MUNICIPIO', 'O código IBGE do município deve conter 7 dígitos.');
      end if;
      if v_dep is null or v_dep not in ('estadual', 'municipal', 'nao_informada') then
        perform private.validation_error('DEPENDENCIA', 'Informe a dependência administrativa: 0 (Não informada), 1 (Estadual) ou 2 (Municipal).');
      end if;
      if v_dep = 'nao_informada' then v_dep := null; end if;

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
