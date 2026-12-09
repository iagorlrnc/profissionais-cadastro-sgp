-- Formação acadêmica e quilombola. Quando o tipo (CO_TIPO_FORMACAO_ACADEMICA) é 0 - Não informada, os demais campos
-- da formação podem ficar vazios. Com qualquer outro tipo, a área de conhecimento é obrigatória
-- (os demais campos da formação continuam opcionais, como no modelo oficial).
-- Campos em branco gravados como 0 (Não informado), código existente no domínio oficial de cada um:
-- sexo, raça/cor, quilombola, nível de escolaridade, deficiência, tipo de formação acadêmica e
-- tipo de vínculo empregatício.
-- Reexecutável.

alter table public.professionals alter column co_area_conhecimento_formacao_academica drop not null;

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

  -- Em branco equivale a 0 (Não informado)
  new.profissional_sexo := coalesce(new.profissional_sexo, 0);
  new.profissional_raca_cor := coalesce(new.profissional_raca_cor, 0);
  new.profissional_quilombola := coalesce(new.profissional_quilombola, 0);
  new.co_nivel_escolaridade := coalesce(new.co_nivel_escolaridade, 0);
  new.co_tipo_formacao_academica := coalesce(new.co_tipo_formacao_academica, 0);
  if new.profissional_deficiencia is null or cardinality(new.profissional_deficiencia) = 0 then
    new.profissional_deficiencia := array[0];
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
  -- Área de conhecimento: obrigatória só quando o tipo de formação é diferente de 0 (Não informada)
  if new.co_area_conhecimento_formacao_academica is null
     and new.co_tipo_formacao_academica is not null and new.co_tipo_formacao_academica <> 0 then
    e := e || '{"CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA":"Campo obrigatório quando o tipo de formação acadêmica é diferente de 0 (Não informada)."}';
  end if;
  e := private.check_code(e, 'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', 'area_conhecimento',
         new.co_area_conhecimento_formacao_academica, false,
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

  -- Tipo de vínculo empregatício em branco equivale a 0 (Não informado)
  new.co_tipo_vinculo := coalesce(new.co_tipo_vinculo, 0);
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
