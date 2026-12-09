-- =============================================================================
-- Funções de apoio, validação e gatilhos
--   * Perfil do usuário logado (staff, admin, superadmin, rede) usado pelas políticas RLS.
--   * Validação de profissionais e vínculos com os códigos oficiais (também nas importações).
--   * Rede de cada registro atribuída e protegida por gatilhos: ninguém grava em rede alheia.
--   * Auditoria imutável de todas as alterações (CPF mascarado).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Usuário logado: perfil e rede
-- -----------------------------------------------------------------------------
-- -----------------------------------------------------------------------------
-- Perfis de acesso
-- -----------------------------------------------------------------------------
create or replace function public.current_staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select au.role from public.admin_users au where au.user_id = auth.uid() and au.active
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active)
$$;

create or replace function public.is_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role = 'superadmin')
$$;

-- Administrador da rede ou superadmin
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role in ('admin', 'superadmin'))
$$;

create or replace function public.current_network_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select au.network_id from public.admin_users au where au.user_id = auth.uid() and au.active
$$;

-- Acesso a uma rede: superadmin ou membro ativo da própria rede
create or replace function public.can_access_network(p_network uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users au
                  where au.user_id = auth.uid() and au.active
                    and (au.role = 'superadmin' or au.network_id = p_network))
$$;

create or replace function private.require_staff()
returns void language plpgsql stable set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
end $$;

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
-- Validação, rede, auditoria e apoio
-- -----------------------------------------------------------------------------
-- -----------------------------------------------------------------------------
-- Utilitários de validação
-- -----------------------------------------------------------------------------
create or replace function public.is_valid_cpf(p text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  d int[];
  s int;
  r int;
  i int;
begin
  if p is null or p !~ '^[0-9]{11}$' then return false; end if;
  if p = repeat(substr(p, 1, 1), 11) then return false; end if;
  for i in 1..11 loop d[i] := substr(p, i, 1)::int; end loop;
  s := 0;
  for i in 1..9 loop s := s + d[i] * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> d[10] then return false; end if;
  s := 0;
  for i in 1..10 loop s := s + d[i] * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = d[11];
end $$;

create or replace function public.mask_cpf(p text)
returns text language sql immutable set search_path = '' as $$
  select case when p ~ '^[0-9]{11}$'
    then '***.' || substr(p, 4, 3) || '.' || substr(p, 7, 3) || '-**'
    else null end
$$;

create or replace function private.clean_text(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(trim(p), '\s+', ' ', 'g'), '')
$$;

create or replace function private.digits(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '')
$$;

create or replace function private.lookup_ok(p_domain text, p_code int, p_only_active boolean)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.lookup_tables lt
    where lt.domain = p_domain and lt.code = p_code and (lt.active or not p_only_active)
  )
$$;

-- Acumula erro de domínio para um campo codificado
create or replace function private.check_code(
  e jsonb, p_field text, p_domain text, p_value int, p_required boolean, p_changed boolean)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if p_value is null then
    if p_required then
      return e || jsonb_build_object(p_field, 'Campo obrigatório.');
    end if;
    return e;
  end if;
  -- Valores já gravados continuam válidos mesmo que o código seja desativado depois
  if not private.lookup_ok(p_domain, p_value, p_changed) then
    return e || jsonb_build_object(p_field, format('Código %s não pertence ao domínio oficial.', p_value));
  end if;
  return e;
end $$;

create or replace function private.raise_validation(e jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  msg text;
begin
  if e is null or e = '{}'::jsonb then return; end if;
  select string_agg(key || ': ' || value, E'\n' order by key) into msg from jsonb_each_text(e);
  raise exception using
    errcode = '22023',
    message = 'Dados inválidos.' || E'\n' || msg,
    detail  = e::text,
    hint    = 'VALIDATION';
end $$;

-- Padrão de texto alfabético (inclui acentuação latina)
create or replace function private.is_alpha_text(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p ~ '^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'' .-]*$'
$$;

-- -----------------------------------------------------------------------------
-- Validação/normalização de profissionais
-- -----------------------------------------------------------------------------
create or replace function private.validate_professional()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e jsonb := '{}'::jsonb;
  ins boolean := (tg_op = 'INSERT');
  this_year int := extract(year from current_date)::int;
  code int;
  has_municipios boolean;
begin
  -- Normalização
  new.profissional_cpf               := private.digits(new.profissional_cpf);
  new.profissional_nome              := private.clean_text(new.profissional_nome);
  new.profissional_nome_social       := private.clean_text(new.profissional_nome_social);
  new.profissional_telefone          := private.digits(new.profissional_telefone);
  new.profissional_e_mail            := lower(private.clean_text(new.profissional_e_mail));
  new.profissional_ds_logradouro_res := private.clean_text(new.profissional_ds_logradouro_res);
  new.profissional_nu_endereco_res   := upper(private.clean_text(new.profissional_nu_endereco_res));
  new.profissional_bairro_res        := private.clean_text(new.profissional_bairro_res);
  new.profissional_cep_res           := private.digits(new.profissional_cep_res);
  new.no_instituicao_ensino_formacao_academica := private.clean_text(new.no_instituicao_ensino_formacao_academica);

  -- Identificação
  if new.profissional_cpf is null then
    e := e || '{"PROFISSIONAL_CPF":"Campo obrigatório."}';
  elsif not public.is_valid_cpf(new.profissional_cpf) then
    e := e || '{"PROFISSIONAL_CPF":"CPF inválido."}';
  end if;

  if new.profissional_nome is null then
    e := e || '{"PROFISSIONAL_NOME":"Campo obrigatório."}';
  elsif length(new.profissional_nome) < 3 or length(new.profissional_nome) > 150 or not private.is_alpha_text(new.profissional_nome) then
    e := e || '{"PROFISSIONAL_NOME":"Informe o nome completo usando apenas letras (3 a 150 caracteres)."}';
  end if;

  if new.profissional_nome_social is not null
     and (length(new.profissional_nome_social) > 150 or not private.is_alpha_text(new.profissional_nome_social)) then
    e := e || '{"PROFISSIONAL_NOME_SOCIAL":"O nome social deve conter apenas letras (até 150 caracteres)."}';
  end if;

  if new.profissional_dt_nascimento is null then
    e := e || '{"PROFISSIONAL_DT_NASCIMENTO":"Campo obrigatório."}';
  elsif new.profissional_dt_nascimento < date '1900-01-01' or new.profissional_dt_nascimento > current_date then
    e := e || '{"PROFISSIONAL_DT_NASCIMENTO":"Data de nascimento inválida."}';
  end if;

  e := private.check_code(e, 'PROFISSIONAL_SEXO', 'sexo', new.profissional_sexo, true,
         ins or new.profissional_sexo is distinct from old.profissional_sexo);
  e := private.check_code(e, 'PROFISSIONAL_GENERO', 'genero', new.profissional_genero, false,
         ins or new.profissional_genero is distinct from old.profissional_genero);
  e := private.check_code(e, 'PROFISSIONAL_RACA_COR', 'raca_cor', new.profissional_raca_cor, true,
         ins or new.profissional_raca_cor is distinct from old.profissional_raca_cor);
  e := private.check_code(e, 'PROFISSIONAL_QUILOMBOLA', 'quilombola', new.profissional_quilombola, true,
         ins or new.profissional_quilombola is distinct from old.profissional_quilombola);
  e := private.check_code(e, 'PROFISSIONAL_NACIONALIDADE', 'nacionalidade', new.profissional_nacionalidade, true,
         ins or new.profissional_nacionalidade is distinct from old.profissional_nacionalidade);

  if new.profissional_telefone is not null and new.profissional_telefone !~ '^[0-9]{10,12}$' then
    e := e || '{"PROFISSIONAL_TELEFONE":"Telefone deve conter DDD e número (10 a 12 dígitos)."}';
  end if;

  if new.profissional_e_mail is not null
     and (length(new.profissional_e_mail) > 254 or new.profissional_e_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    e := e || '{"PROFISSIONAL_E_MAIL":"E-mail inválido."}';
  end if;

  e := private.check_code(e, 'CO_NIVEL_ESCOLARIDADE', 'nivel_escolaridade', new.co_nivel_escolaridade, true,
         ins or new.co_nivel_escolaridade is distinct from old.co_nivel_escolaridade);
  e := private.check_code(e, 'CO_TIPO_ENSINO_MEDIO', 'tipo_ensino_medio', new.co_tipo_ensino_medio, false,
         ins or new.co_tipo_ensino_medio is distinct from old.co_tipo_ensino_medio);
  e := private.check_code(e, 'NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL', 'natureza_instituicao_medio',
         new.natureza_instituicao_medio_profissional, false,
         ins or new.natureza_instituicao_medio_profissional is distinct from old.natureza_instituicao_medio_profissional);

  -- Endereço & localização
  if new.profissional_co_uf_res is null then
    e := e || '{"PROFISSIONAL_CO_UF_RES":"Campo obrigatório."}';
  elsif not exists (select 1 from public.ibge_ufs u where u.code = new.profissional_co_uf_res) then
    e := e || '{"PROFISSIONAL_CO_UF_RES":"Código IBGE de UF inválido."}';
  end if;

  if new.profissional_co_municipio_res is null then
    e := e || '{"PROFISSIONAL_CO_MUNICIPIO_RES":"Campo obrigatório."}';
  elsif new.profissional_co_municipio_res not between 1000000 and 9999999
     or (new.profissional_co_uf_res is not null and new.profissional_co_municipio_res / 100000 <> new.profissional_co_uf_res) then
    e := e || '{"PROFISSIONAL_CO_MUNICIPIO_RES":"Código IBGE do município inválido ou de outra UF."}';
  else
    select exists (select 1 from public.ibge_municipios m where m.uf_code = new.profissional_co_uf_res) into has_municipios;
    if has_municipios and not exists (select 1 from public.ibge_municipios m where m.code = new.profissional_co_municipio_res) then
      e := e || '{"PROFISSIONAL_CO_MUNICIPIO_RES":"Município não encontrado na base do IBGE."}';
    end if;
  end if;

  if new.profissional_ds_logradouro_res is not null and length(new.profissional_ds_logradouro_res) > 1000 then
    e := e || '{"PROFISSIONAL_DS_LOGRADOURO_RES":"Máximo de 1000 caracteres."}';
  end if;
  if new.profissional_nu_endereco_res is not null and new.profissional_nu_endereco_res !~ '^[0-9A-Z]{1,6}$' then
    e := e || '{"PROFISSIONAL_NU_ENDERECO_RES":"Até 6 caracteres alfanuméricos (sem número, informe 00)."}';
  end if;
  if new.profissional_bairro_res is not null and length(new.profissional_bairro_res) > 1000 then
    e := e || '{"PROFISSIONAL_BAIRRO_RES":"Máximo de 1000 caracteres."}';
  end if;
  if new.profissional_cep_res is not null and new.profissional_cep_res !~ '^[0-9]{8}$' then
    e := e || '{"PROFISSIONAL_CEP_RES":"CEP deve conter 8 dígitos."}';
  end if;
  e := private.check_code(e, 'PROFISSIONAL_LOCALIZACAO_GEOGRAFICA', 'localizacao_geografica',
         new.profissional_localizacao_geografica, false,
         ins or new.profissional_localizacao_geografica is distinct from old.profissional_localizacao_geografica);
  e := private.check_code(e, 'PROFISSIONAL_LOCALIZACAO_DIFERENCIADA', 'localizacao_diferenciada',
         new.profissional_localizacao_diferenciada, false,
         ins or new.profissional_localizacao_diferenciada is distinct from old.profissional_localizacao_diferenciada);

  -- Deficiência (multivalorado)
  if new.profissional_deficiencia is null or cardinality(new.profissional_deficiencia) = 0 then
    e := e || '{"PROFISSIONAL_DEFICIENCIA":"Campo obrigatório."}';
  else
    select array_agg(distinct x order by x) into new.profissional_deficiencia
      from unnest(new.profissional_deficiencia) x where x is not null;
    foreach code in array coalesce(new.profissional_deficiencia, '{}'::int[]) loop
      if not private.lookup_ok('deficiencia', code,
               ins or not (code = any (coalesce(old.profissional_deficiencia, '{}'::int[])))) then
        e := e || jsonb_build_object('PROFISSIONAL_DEFICIENCIA', format('Código %s não pertence ao domínio oficial.', code));
      end if;
    end loop;
    if cardinality(new.profissional_deficiencia) > 1
       and (0 = any (new.profissional_deficiencia) or 11 = any (new.profissional_deficiencia)) then
      e := e || '{"PROFISSIONAL_DEFICIENCIA":"Os códigos 0 (Não informado) e 11 (Não possui) não podem ser combinados com outros."}';
    end if;
  end if;

  -- Formação acadêmica
  e := private.check_code(e, 'CO_TIPO_FORMACAO_ACADEMICA', 'tipo_formacao_academica', new.co_tipo_formacao_academica, true,
         ins or new.co_tipo_formacao_academica is distinct from old.co_tipo_formacao_academica);
  e := private.check_code(e, 'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', 'area_conhecimento',
         new.co_area_conhecimento_formacao_academica, true,
         ins or new.co_area_conhecimento_formacao_academica is distinct from old.co_area_conhecimento_formacao_academica);
  if new.no_instituicao_ensino_formacao_academica is not null
     and (length(new.no_instituicao_ensino_formacao_academica) > 255
          or new.no_instituicao_ensino_formacao_academica !~ '^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'' .()&/-]*$') then
    e := e || '{"NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA":"Use apenas letras (até 255 caracteres)."}';
  end if;
  e := private.check_code(e, 'NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL', 'natureza_instituicao_superior',
         new.natureza_instituicao_superior_profissional, false,
         ins or new.natureza_instituicao_superior_profissional is distinct from old.natureza_instituicao_superior_profissional);

  if new.ano_inicio_formacao_academica is not null
     and (new.ano_inicio_formacao_academica < 1900 or new.ano_inicio_formacao_academica > this_year) then
    e := e || jsonb_build_object('ANO_INICIO_FORMACAO_ACADEMICA', format('Ano deve estar entre 1900 e %s.', this_year));
  end if;
  if new.ano_conclusao_formacao_academica is not null
     and (new.ano_conclusao_formacao_academica < 1900 or new.ano_conclusao_formacao_academica > this_year + 10) then
    e := e || jsonb_build_object('ANO_CONCLUSAO_FORMACAO_ACADEMICA', format('Ano deve estar entre 1900 e %s.', this_year + 10));
  elsif new.ano_conclusao_formacao_academica is not null and new.ano_inicio_formacao_academica is not null
     and new.ano_conclusao_formacao_academica < new.ano_inicio_formacao_academica then
    e := e || '{"ANO_CONCLUSAO_FORMACAO_ACADEMICA":"O ano de conclusão não pode ser anterior ao ano de início."}';
  end if;
  if new.ano_inicio_formacao_academica is not null and new.profissional_dt_nascimento is not null
     and new.ano_inicio_formacao_academica < extract(year from new.profissional_dt_nascimento) then
    e := e || '{"ANO_INICIO_FORMACAO_ACADEMICA":"O ano de início não pode ser anterior ao nascimento."}';
  end if;

  perform private.raise_validation(e);

  -- Controle
  if ins then
    new.created_at := now();
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.id := old.id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.origem := old.origem;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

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
-- Instituições, domínios e configurações: normalização simples
-- -----------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function private.settings_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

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
-- Auditoria
-- -----------------------------------------------------------------------------
create or replace function private.actor_email()
returns text language sql stable security definer set search_path = '' as $$
  select au.email from public.admin_users au where au.user_id = auth.uid()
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
  v_name text;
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

  -- Minimização: CPF nunca é gravado em claro no histórico
  if v_old ? 'profissional_cpf' then
    v_old := jsonb_set(v_old, '{profissional_cpf}', to_jsonb(public.mask_cpf(v_old ->> 'profissional_cpf')));
  end if;
  if v_new ? 'profissional_cpf' then
    v_new := jsonb_set(v_new, '{profissional_cpf}', to_jsonb(public.mask_cpf(v_new ->> 'profissional_cpf')));
  end if;

  v_action := case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end;

  case tg_table_name
    when 'professionals' then
      v_prof := (v_row ->> 'id')::uuid;
      v_name := coalesce(v_new ->> 'profissional_nome', v_old ->> 'profissional_nome',
                         (select p.profissional_nome from public.professionals p where p.id = v_prof));
      v_summary := case tg_op
        when 'INSERT' then 'Cadastro de profissional' || case when auth.uid() is null then ' (formulário público)' else '' end
        when 'UPDATE' then 'Alteração de dados do profissional'
        else 'Exclusão de profissional' end || coalesce(': ' || v_name, '');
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

-- Histórico imutável: nenhuma alteração ou exclusão é aceita
create or replace function private.block_audit_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'O histórico de alterações não pode ser modificado.' using errcode = '42501';
end $$;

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

create or replace function private.import_history_network()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.network_id := coalesce(new.network_id, public.current_network_id());
  return new;
end $$;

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

-- -----------------------------------------------------------------------------
-- Gatilhos
-- -----------------------------------------------------------------------------
create trigger professionals_validate
  before insert or update on public.professionals
  for each row execute function private.validate_professional();
create trigger professional_links_validate
  before insert or update on public.professional_links
  for each row execute function private.validate_link();
create trigger institutions_touch before update on public.institutions
  for each row execute function private.touch_updated_at();
create trigger lookup_tables_touch before update on public.lookup_tables
  for each row execute function private.touch_updated_at();
create trigger admin_users_touch before update on public.admin_users
  for each row execute function private.touch_updated_at();
create trigger system_settings_touch before insert or update on public.system_settings
  for each row execute function private.settings_touch();
create trigger admin_users_protect before update or delete on public.admin_users
  for each row execute function private.protect_admin_users();
create trigger professionals_audit after insert or update or delete on public.professionals
  for each row execute function private.audit_row();
create trigger professional_links_audit after insert or update or delete on public.professional_links
  for each row execute function private.audit_row();
create trigger institutions_audit after insert or update or delete on public.institutions
  for each row execute function private.audit_row();
create trigger admin_users_audit after insert or update or delete on public.admin_users
  for each row execute function private.audit_row('user_id');
create trigger system_settings_audit after insert or update or delete on public.system_settings
  for each row execute function private.audit_row('key');
create trigger lookup_tables_audit after insert or update or delete on public.lookup_tables
  for each row execute function private.audit_row();
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.block_audit_change();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function private.block_audit_change();
create trigger professionals_assign_network before insert or update on public.professionals
  for each row execute function private.assign_network();
create trigger professional_links_assign_network before insert or update on public.professional_links
  for each row execute function private.assign_network();
create trigger institutions_assign_network before insert or update on public.institutions
  for each row execute function private.assign_network();
create trigger import_history_network before insert on public.import_history
  for each row execute function private.import_history_network();
create trigger audit_logs_network before insert on public.audit_logs
  for each row execute function private.audit_network();
create trigger networks_validate before insert or update on public.networks
  for each row execute function private.validate_network();
create trigger networks_audit after insert or update or delete on public.networks
  for each row execute function private.audit_row();
