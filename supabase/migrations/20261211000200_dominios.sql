-- =============================================================================
-- Domínios oficiais — transcritos dos comentários do cabeçalho da planilha
-- modelo v4. Nenhuma descrição foi criada: códigos sem significado
-- disponível na planilha (ex.: função 13, demais nacionalidades ISO) não
-- foram cadastrados e podem ser incluídos pelo administrador.
-- =============================================================================

insert into public.lookup_domains (domain, name, source_field, multi_value, description) values
  ('sexo',                         'Sexo',                                          'PROFISSIONAL_SEXO', false, null),
  ('genero',                       'Gênero',                                        'PROFISSIONAL_GENERO', false, null),
  ('raca_cor',                     'Raça/Cor',                                      'PROFISSIONAL_RACA_COR', false, null),
  ('quilombola',                   'Autodeclaração quilombola',                     'PROFISSIONAL_QUILOMBOLA', false, null),
  ('nacionalidade',                'Nacionalidade (ISO 3166-1 numérico)',           'PROFISSIONAL_NACIONALIDADE', false, 'A planilha lista apenas os países da América do Sul; demais códigos devem ser consultados no manual oficial e cadastrados pelo administrador.'),
  ('nivel_escolaridade',           'Nível de escolaridade',                         'CO_NIVEL_ESCOLARIDADE', false, null),
  ('tipo_ensino_medio',            'Tipo de ensino médio',                          'CO_TIPO_ENSINO_MEDIO', false, null),
  ('natureza_instituicao_medio',   'Natureza administrativa da instituição (ensino médio)', 'NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL', false, null),
  ('localizacao_geografica',       'Localização geográfica',                        'PROFISSIONAL_LOCALIZACAO_GEOGRAFICA', false, null),
  ('localizacao_diferenciada',     'Localização diferenciada',                      'PROFISSIONAL_LOCALIZACAO_DIFERENCIADA', false, null),
  ('deficiencia',                  'Deficiência, TEA ou altas habilidades/superdotação', 'PROFISSIONAL_DEFICIENCIA', true, 'Aceita múltiplos códigos (separador ";" na planilha).'),
  ('tipo_formacao_academica',      'Tipo de formação acadêmica',                    'CO_TIPO_FORMACAO_ACADEMICA', false, null),
  ('area_conhecimento',            'Área de conhecimento da formação',              'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', false, null),
  ('natureza_instituicao_superior','Natureza administrativa da instituição (ensino superior)', 'NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL', false, null),
  ('tipo_vinculo',                 'Tipo de vínculo empregatício',                  'CO_TIPO_VINCULO', false, null),
  ('situacao_vinculo',             'Situação do vínculo',                           'SITUACAO_VINCULO_PROFISSIONAL_REDE', false, null),
  ('funcao',                       'Função exercida',                               'CO_FUNCAO', false, null);

insert into public.lookup_tables (domain, code, description, group_label, sort_order) values
  -- PROFISSIONAL_SEXO
  ('sexo', 0, 'Não Informado', null, 0),
  ('sexo', 1, 'Masculino', null, 1),
  ('sexo', 2, 'Feminino', null, 2),
  ('sexo', 3, 'Intersexo', null, 3),
  ('sexo', 4, 'Prefere não informar', null, 4),
  -- PROFISSIONAL_GENERO
  ('genero', 0, 'Não informado', null, 0),
  ('genero', 1, 'Cisgênero', null, 1),
  ('genero', 2, 'Transgênero', null, 2),
  ('genero', 3, 'Não-binário', null, 3),
  ('genero', 4, 'Outro', null, 4),
  ('genero', 5, 'Prefiro não informar', null, 5),
  -- PROFISSIONAL_RACA_COR
  ('raca_cor', 0, 'Não informado', null, 0),
  ('raca_cor', 1, 'Branco(a)', null, 1),
  ('raca_cor', 2, 'Preto(a)', null, 2),
  ('raca_cor', 3, 'Pardo(a)', null, 3),
  ('raca_cor', 4, 'Indígena', null, 4),
  ('raca_cor', 5, 'Amarelo(a)', null, 5),
  -- PROFISSIONAL_QUILOMBOLA
  ('quilombola', 0, 'Não informado', null, 0),
  ('quilombola', 1, 'Sim', null, 1),
  ('quilombola', 2, 'Não', null, 2),
  -- PROFISSIONAL_NACIONALIDADE (ISO 3166-1 numérico — lista da planilha)
  ('nacionalidade', 0,   'Não informado', null, 0),
  ('nacionalidade', 76,  'Brasil', 'América do Sul', 1),
  ('nacionalidade', 32,  'Argentina', 'América do Sul', 2),
  ('nacionalidade', 68,  'Bolívia', 'América do Sul', 3),
  ('nacionalidade', 152, 'Chile', 'América do Sul', 4),
  ('nacionalidade', 170, 'Colômbia', 'América do Sul', 5),
  ('nacionalidade', 218, 'Equador', 'América do Sul', 6),
  ('nacionalidade', 328, 'Guiana', 'América do Sul', 7),
  ('nacionalidade', 600, 'Paraguai', 'América do Sul', 8),
  ('nacionalidade', 604, 'Peru', 'América do Sul', 9),
  ('nacionalidade', 740, 'Suriname', 'América do Sul', 10),
  ('nacionalidade', 858, 'Uruguai', 'América do Sul', 11),
  ('nacionalidade', 862, 'Venezuela', 'América do Sul', 12),
  -- CO_NIVEL_ESCOLARIDADE
  ('nivel_escolaridade', 0,  'Não informado', null, 0),
  ('nivel_escolaridade', 1,  'Ensino Fundamental Incompleto', null, 1),
  ('nivel_escolaridade', 2,  'Ensino Fundamental Completo', null, 2),
  ('nivel_escolaridade', 3,  'Ensino Médio Incompleto', null, 3),
  ('nivel_escolaridade', 4,  'Ensino Médio Completo', null, 4),
  ('nivel_escolaridade', 5,  'Ensino Técnico Completo', null, 5),
  ('nivel_escolaridade', 6,  'Ensino Superior Incompleto', null, 6),
  ('nivel_escolaridade', 7,  'Ensino Superior Completo', null, 7),
  ('nivel_escolaridade', 8,  'Pós-graduação - Especialização', null, 8),
  ('nivel_escolaridade', 9,  'Pós-graduação - Mestrado', null, 9),
  ('nivel_escolaridade', 10, 'Pós-graduação - Doutorado', null, 10),
  ('nivel_escolaridade', 11, 'Sem instrução', null, 11),
  -- CO_TIPO_ENSINO_MEDIO
  ('tipo_ensino_medio', 1, 'Formação geral', null, 1),
  ('tipo_ensino_medio', 2, 'Modalidade normal / magistério', null, 2),
  ('tipo_ensino_medio', 3, 'Curso técnico', null, 3),
  ('tipo_ensino_medio', 4, 'Magistério indígena - modalidade normal', null, 4),
  -- NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL
  ('natureza_instituicao_medio', 1, 'Pública', null, 1),
  ('natureza_instituicao_medio', 2, 'Privada', null, 2),
  -- PROFISSIONAL_LOCALIZACAO_GEOGRAFICA
  ('localizacao_geografica', 0, 'Não informado', null, 0),
  ('localizacao_geografica', 1, 'Urbana', null, 1),
  ('localizacao_geografica', 2, 'Rural', null, 2),
  -- PROFISSIONAL_LOCALIZACAO_DIFERENCIADA
  ('localizacao_diferenciada', 0, 'Não informado', null, 0),
  ('localizacao_diferenciada', 1, 'Não está em área de localização diferenciada', null, 1),
  ('localizacao_diferenciada', 2, 'Comunidade quilombola', null, 2),
  ('localizacao_diferenciada', 3, 'Terra indígena', null, 3),
  ('localizacao_diferenciada', 4, 'Área de assentamento', null, 4),
  ('localizacao_diferenciada', 5, 'Área onde se localizam povos e comunidades tradicionais', null, 5),
  -- PROFISSIONAL_DEFICIENCIA (multivalorado)
  ('deficiencia', 0,  'Não informado', null, 0),
  ('deficiencia', 1,  'Baixa visão', null, 1),
  ('deficiencia', 2,  'Visão monocular', null, 2),
  ('deficiencia', 3,  'Cegueira', null, 3),
  ('deficiencia', 4,  'Deficiência auditiva', null, 4),
  ('deficiencia', 5,  'Surdez', null, 5),
  ('deficiencia', 6,  'Surdocegueira', null, 6),
  ('deficiencia', 7,  'Deficiência física', null, 7),
  ('deficiencia', 8,  'Deficiência intelectual', null, 8),
  ('deficiencia', 9,  'Transtorno do espectro autista', null, 9),
  ('deficiencia', 10, 'Altas habilidades/superdotação', null, 10),
  ('deficiencia', 11, 'Não possui', null, 11),
  -- CO_TIPO_FORMACAO_ACADEMICA
  ('tipo_formacao_academica', 0, 'Não Informada', null, 0),
  ('tipo_formacao_academica', 1, 'Formação Superior - Tecnológico', null, 1),
  ('tipo_formacao_academica', 2, 'Formação Superior - Licenciatura', null, 2),
  ('tipo_formacao_academica', 3, 'Formação Superior - Bacharelado', null, 3),
  ('tipo_formacao_academica', 5, 'Pós-graduação - Especialização', null, 5),
  ('tipo_formacao_academica', 6, 'Pós-graduação - Mestrado', null, 6),
  ('tipo_formacao_academica', 7, 'Pós-graduação - Doutorado', null, 7),
  ('tipo_formacao_academica', 8, 'Formação Técnica', null, 8),
  -- CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA
  ('area_conhecimento', 0,  'Não informada', null, 0),
  ('area_conhecimento', 1,  'Educação', null, 1),
  ('area_conhecimento', 2,  'Artes e humanidades', null, 2),
  ('area_conhecimento', 3,  'Ciências sociais, comunicação e informação', null, 3),
  ('area_conhecimento', 4,  'Negócios, administração e direito', null, 4),
  ('area_conhecimento', 5,  'Ciências naturais, matemática e estatística', null, 5),
  ('area_conhecimento', 6,  'Computação e Tecnologias da Informação e Comunicação (TIC)', null, 6),
  ('area_conhecimento', 7,  'Engenharia, produção e construção', null, 7),
  ('area_conhecimento', 8,  'Agricultura, silvicultura, pesca e veterinária', null, 8),
  ('area_conhecimento', 9,  'Saúde e bem-estar', null, 9),
  ('area_conhecimento', 10, 'Serviços', null, 10),
  ('area_conhecimento', 99, 'Programas básicos', null, 99),
  -- NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL
  ('natureza_instituicao_superior', 0, 'Não informada', null, 0),
  ('natureza_instituicao_superior', 1, 'Pública', null, 1),
  ('natureza_instituicao_superior', 2, 'Privada', null, 2),
  -- CO_TIPO_VINCULO
  ('tipo_vinculo', 0, 'Não informado', null, 0),
  ('tipo_vinculo', 1, 'Estatutário efetivo', null, 1),
  ('tipo_vinculo', 2, 'Contrato temporário', null, 2),
  ('tipo_vinculo', 3, 'Terceirizado', null, 3),
  ('tipo_vinculo', 4, 'Contrato CLT', null, 4),
  ('tipo_vinculo', 5, 'Cargo comissionado', null, 5),
  -- SITUACAO_VINCULO_PROFISSIONAL_REDE
  ('situacao_vinculo', 1, 'Ativo', null, 1),
  ('situacao_vinculo', 2, 'Inativo', null, 2),
  ('situacao_vinculo', 3, 'Suspenso', null, 3),
  ('situacao_vinculo', 4, 'Licença', null, 4),
  ('situacao_vinculo', 5, 'Readaptado', null, 5),
  ('situacao_vinculo', 0, 'Não Aplicável', null, 6),
  -- CO_FUNCAO
  ('funcao', 1,  'Docente', 'Dentro da sala de aula', 1),
  ('funcao', 2,  'Tradutor(a) e Intérprete de Libras', 'Dentro da sala de aula', 2),
  ('funcao', 3,  'Guia-Intérprete', 'Dentro da sala de aula', 3),
  ('funcao', 4,  'Auxiliar/assistente educacional', 'Dentro da sala de aula', 4),
  ('funcao', 5,  'Docente titular - coordenador(a) de tutoria (de módulo ou disciplina) - EaD', 'Dentro da sala de aula', 5),
  ('funcao', 6,  'Profissional de apoio escolar para alunos com deficiência (Lei nº 13.146/2015)', 'Dentro da sala de aula', 6),
  ('funcao', 7,  'Profissional/monitor de atividade complementar', 'Dentro da sala de aula', 7),
  ('funcao', 8,  'Docente tutor(a) - auxiliar (de módulo ou disciplina) - EaD', 'Dentro da sala de aula', 8),
  ('funcao', 9,  'Instrutor(a) de educação profissional', 'Dentro da sala de aula', 9),
  ('funcao', 10, 'Diretor(a)', 'Na instituição de ensino', 10),
  ('funcao', 16, 'Vice Diretor(a)', 'Na instituição de ensino', 11),
  ('funcao', 11, 'Coordenador(a) Pedagógico(a)', 'Na instituição de ensino', 12),
  ('funcao', 12, 'Secretário(a) Escolar', 'Na instituição de ensino', 13),
  ('funcao', 15, 'Merendeira', 'Na instituição de ensino', 14),
  ('funcao', 17, 'Auxiliar na escola', 'Na instituição de ensino', 15),
  ('funcao', 14, 'Gestor (a)', 'Na secretaria de educação', 16),
  ('funcao', 99, 'Outros', 'Demais funções', 17);

insert into public.ibge_ufs (code, sigla, nome) values
  (11,'RO','Rondônia'),(12,'AC','Acre'),(13,'AM','Amazonas'),(14,'RR','Roraima'),
  (15,'PA','Pará'),(16,'AP','Amapá'),(17,'TO','Tocantins'),(21,'MA','Maranhão'),
  (22,'PI','Piauí'),(23,'CE','Ceará'),(24,'RN','Rio Grande do Norte'),(25,'PB','Paraíba'),
  (26,'PE','Pernambuco'),(27,'AL','Alagoas'),(28,'SE','Sergipe'),(29,'BA','Bahia'),
  (31,'MG','Minas Gerais'),(32,'ES','Espírito Santo'),(33,'RJ','Rio de Janeiro'),(35,'SP','São Paulo'),
  (41,'PR','Paraná'),(42,'SC','Santa Catarina'),(43,'RS','Rio Grande do Sul'),
  (50,'MS','Mato Grosso do Sul'),(51,'MT','Mato Grosso'),(52,'GO','Goiás'),(53,'DF','Distrito Federal');

insert into public.system_settings (key, value, description, is_public) values
  ('org_name',            '"MEC Gestão Presente"'::jsonb, 'Nome da plataforma exibido no domínio principal e nos painéis', true),
  ('public_form_enabled', 'true'::jsonb,  'Formulário público aceitando novos cadastros', true),
  ('public_form_notice',  '"Os dados informados serão utilizados exclusivamente para a gestão dos profissionais da rede de ensino, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018)."'::jsonb, 'Aviso de privacidade exibido no formulário público', true),
  ('default_uf',          'null'::jsonb, 'UF (código IBGE) pré-selecionada no formulário', true);

-- Funções exercidas (CO_FUNCAO) atendidas pela plataforma:
--   Na instituição de ensino: 10 Diretor(a), 11 Coordenador(a) Pedagógico(a), 12 Secretário(a) Escolar
--   Na secretaria de educação: 14 Gestor(a)
-- Os demais códigos oficiais ficam cadastrados, porém inativos: não aparecem no formulário e são
-- rejeitados em novos cadastros/importações. O superadmin pode reativá-los em "Tabelas auxiliares".
update public.lookup_tables set active = (code in (10, 11, 12, 14)) where domain = 'funcao';

-- Rede inicial: Tocantins (to.<domínio>). Novas redes são criadas pelo superadmin.
insert into public.networks (uf_code, sigla, nome, form_enabled, form_notice) values
  (17, 'to', 'MEC Gestão Presente - Tocantins', true,
   'Os dados informados serão utilizados exclusivamente para a gestão dos profissionais da rede de ensino, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).');
