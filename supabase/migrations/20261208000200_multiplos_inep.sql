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

create or replace function public.submit_public_registration(p_professional jsonb, p_link jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_id uuid;
  v_cpf text;
  v_link jsonb;
begin
  select coalesce((s.value #>> '{}')::boolean, false) into v_enabled
    from public.system_settings s where s.key = 'public_form_enabled';
  if not coalesce(v_enabled, false) then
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
  if exists (select 1 from public.professionals p where p.profissional_cpf = v_cpf) then
    perform private.validation_error('PROFISSIONAL_CPF',
      'Este CPF já possui cadastro. Para atualizar seus dados, procure a secretaria de educação.', '23505');
  end if;

  v_id := private.insert_professional(p_professional, 'publico');
  for v_link in select * from private.link_list(p_link) loop
    perform private.upsert_link(v_id, v_link);
  end loop;

  return jsonb_build_object(
    'protocolo', upper(substr(replace(v_id::text, '-', ''), 1, 10)),
    'registrado_em', now());
exception
  when unique_violation then
    if sqlerrm like '%profissional_cpf%' or sqlerrm like '%professionals_profissional_cpf_key%' then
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
  v_link jsonb;
begin
  perform private.require_staff();
  if exists (select 1 from public.professionals p where p.profissional_cpf = v_cpf and p.id is distinct from p_id) then
    perform private.validation_error('PROFISSIONAL_CPF', 'Já existe um profissional cadastrado com este CPF.', '23505');
  end if;

  if v_id is null then
    v_id := private.insert_professional(p_professional, 'admin');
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
