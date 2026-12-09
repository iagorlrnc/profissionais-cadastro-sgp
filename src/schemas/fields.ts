/**
 * Metadados oficiais das 39 colunas da planilha
 * "planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx".
 * Ordem, identificadores técnicos (linha 2), descrições (linha 3),
 * obrigatoriedade (*) e formatos (comentários do cabeçalho) foram
 * transcritos da planilha. Este arquivo é a fonte única para formulário,
 * importação, exportação e telas de detalhe.
 */

export type FieldKind = 'cpf' | 'text' | 'alpha' | 'date' | 'code' | 'multicode' | 'phone' | 'email' | 'uf' | 'municipio' | 'cep' | 'number' | 'year' | 'inep' | 'digits' | 'house';

export type DomainKey =
  | 'sexo' | 'genero' | 'raca_cor' | 'quilombola' | 'nacionalidade' | 'nivel_escolaridade'
  | 'tipo_ensino_medio' | 'natureza_instituicao_medio' | 'localizacao_geografica'
  | 'localizacao_diferenciada' | 'deficiencia' | 'tipo_formacao_academica' | 'area_conhecimento'
  | 'natureza_instituicao_superior' | 'tipo_vinculo' | 'situacao_vinculo' | 'funcao';

export type FieldGroup = 'identificacao' | 'endereco' | 'caracteristicas' | 'formacao' | 'vinculo';

export interface FieldDef {
  /** Coluna na planilha (A..AM) */
  letter: string;
  /** Identificador técnico oficial (linha 2) */
  key: string;
  /** Nome da coluna no banco (identificador em minúsculas) */
  column: string;
  group: FieldGroup;
  /** Rótulo curto para o formulário */
  label: string;
  /** Descrição oficial (linha 3) sem o asterisco */
  description: string;
  required: boolean;
  /** Obrigatório apenas quando outro campo está preenchido com valor fora de `except` */
  requiredWhen?: { column: string; except: string[]; message: string };
  kind: FieldKind;
  domain?: DomainKey;
  /** Orientação de preenchimento (comentário da planilha) */
  hint?: string;
  maxLength?: number;
  table: 'professional' | 'link';
}

export const GROUP_LABELS: Record<FieldGroup, string> = {
  identificacao: 'Identificação & Profissional',
  endereco: 'Endereço & Localização',
  caracteristicas: 'Características pessoais & Deficiências',
  formacao: 'Formação Acadêmica (Relacionada a Atuação Prática)',
  vinculo: 'Vínculo & Lotação',
};

const f = (d: Omit<FieldDef, 'column' | 'table'> & { table?: FieldDef['table'] }): FieldDef => ({
  ...d,
  column: d.key.toLowerCase(),
  table: d.table ?? (d.group === 'vinculo' ? 'link' : 'professional'),
});

export const FIELDS: FieldDef[] = [
  f({ letter: 'A', key: 'PROFISSIONAL_CPF', group: 'identificacao', label: 'CPF', description: 'Número do CPF do Profissional de Educação', required: true, kind: 'cpf', hint: 'Sequência de 11 caracteres numéricos' }),
  f({ letter: 'B', key: 'PROFISSIONAL_NOME', group: 'identificacao', label: 'Nome completo', description: 'Nome Completo do Profissional da Educação', required: true, kind: 'alpha', maxLength: 150 }),
  f({ letter: 'C', key: 'PROFISSIONAL_NOME_SOCIAL', group: 'identificacao', label: 'Nome social', description: 'Nome Social do Profissional da Educação', required: false, kind: 'alpha', maxLength: 150, hint: 'Sequência de caracteres alfabéticos' }),
  f({ letter: 'D', key: 'PROFISSIONAL_DT_NASCIMENTO', group: 'identificacao', label: 'Data de nascimento', description: 'Data de Nascimento do Profissional da Educação', required: true, kind: 'date', hint: 'Data no formato DD/MM/AAAA' }),
  f({ letter: 'E', key: 'PROFISSIONAL_SEXO', group: 'identificacao', label: 'Sexo', description: 'Sexo do Profissional da Educação', required: true, kind: 'code', domain: 'sexo' }),
  f({ letter: 'F', key: 'PROFISSIONAL_GENERO', group: 'identificacao', label: 'Gênero', description: 'Gênero do Profissional da Educação', required: false, kind: 'code', domain: 'genero' }),
  f({ letter: 'G', key: 'PROFISSIONAL_RACA_COR', group: 'identificacao', label: 'Raça/Cor', description: 'Raça/Cor do Profissional da Educação', required: true, kind: 'code', domain: 'raca_cor' }),
  f({ letter: 'H', key: 'PROFISSIONAL_QUILOMBOLA', group: 'identificacao', label: 'Autodeclaração quilombola', description: 'Profissional da Educação se Autodeclara Quilombola', required: true, kind: 'code', domain: 'quilombola' }),
  f({ letter: 'I', key: 'PROFISSIONAL_NACIONALIDADE', group: 'identificacao', label: 'Nacionalidade', description: 'Nacionalidade do Profissional da Educação', required: true, kind: 'code', domain: 'nacionalidade', hint: 'Código no formato ISO 3166-1 numérico' }),
  f({ letter: 'J', key: 'PROFISSIONAL_TELEFONE', group: 'identificacao', label: 'Telefone', description: 'Telefone de Contato do Profissional da Educação', required: false, kind: 'phone', hint: '(DDD) e número — 10 a 12 dígitos' }),
  f({ letter: 'K', key: 'PROFISSIONAL_E_MAIL', group: 'identificacao', label: 'E-mail', description: 'E-mail do Profissional da Educação', required: false, kind: 'email', maxLength: 254 }),
  f({ letter: 'L', key: 'CO_NIVEL_ESCOLARIDADE', group: 'identificacao', label: 'Nível de escolaridade', description: 'Nível de Escolaridade do Profissional da Educação', required: true, kind: 'code', domain: 'nivel_escolaridade' }),
  f({ letter: 'M', key: 'CO_TIPO_ENSINO_MEDIO', group: 'identificacao', label: 'Tipo de ensino médio', description: 'Tipo de Ensino Médio Cursado pelo Profissional da Educação', required: false, kind: 'code', domain: 'tipo_ensino_medio' }),
  f({ letter: 'N', key: 'NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL', group: 'identificacao', label: 'Natureza da instituição do ensino médio', description: 'Natureza Administrativa da Instituição do Ensino Médio do Profissional da Educação', required: false, kind: 'code', domain: 'natureza_instituicao_medio' }),

  f({ letter: 'O', key: 'PROFISSIONAL_CO_UF_RES', group: 'endereco', label: 'UF de residência', description: 'Código IBGE do Estado de Residência do Profissional da Educação', required: true, kind: 'uf', hint: 'Sequência de 2 caracteres numéricos' }),
  f({ letter: 'P', key: 'PROFISSIONAL_CO_MUNICIPIO_RES', group: 'endereco', label: 'Município de residência', description: 'Código IBGE do Município de Residência do Profissional da Educação', required: true, kind: 'municipio', hint: 'Sequência de 7 caracteres numéricos' }),
  f({ letter: 'Q', key: 'PROFISSIONAL_DS_LOGRADOURO_RES', group: 'endereco', label: 'Logradouro', description: 'Endereço de Residência do Profissional da Educação (Logradouro)', required: false, kind: 'text', maxLength: 1000 }),
  f({ letter: 'R', key: 'PROFISSIONAL_NU_ENDERECO_RES', group: 'endereco', label: 'Número', description: 'Número da Residência do Profissional da Educação', required: false, kind: 'house', maxLength: 6, hint: 'Até 6 caracteres alfanuméricos. Caso não possua número, informe 00' }),
  f({ letter: 'S', key: 'PROFISSIONAL_BAIRRO_RES', group: 'endereco', label: 'Bairro', description: 'Bairro de Residência do Profissional da Educação', required: false, kind: 'text', maxLength: 1000 }),
  f({ letter: 'T', key: 'PROFISSIONAL_CEP_RES', group: 'endereco', label: 'CEP', description: 'CEP de Residência do Profissional da Educação', required: false, kind: 'cep', hint: 'Sequência de 8 caracteres numéricos' }),
  f({ letter: 'U', key: 'PROFISSIONAL_LOCALIZACAO_GEOGRAFICA', group: 'endereco', label: 'Localização geográfica', description: 'Localização Geográfica da Residência do Profissional da Educação', required: false, kind: 'code', domain: 'localizacao_geografica' }),
  f({ letter: 'V', key: 'PROFISSIONAL_LOCALIZACAO_DIFERENCIADA', group: 'endereco', label: 'Localização diferenciada', description: 'Localização Diferenciada do Profissional da Educação', required: false, kind: 'code', domain: 'localizacao_diferenciada' }),

  f({ letter: 'W', key: 'PROFISSIONAL_DEFICIENCIA', group: 'caracteristicas', label: 'Deficiência, TEA ou altas habilidades/superdotação', description: 'Profissional da Educação com Deficiência, TEA ou Altas Habilidades/Superdotação', required: true, kind: 'multicode', domain: 'deficiencia', hint: 'Mais de um código: separador ";"' }),

  f({ letter: 'X', key: 'CO_TIPO_FORMACAO_ACADEMICA', group: 'formacao', label: 'Tipo de formação acadêmica', description: 'Tipo de Formação Acadêmica', required: true, kind: 'code', domain: 'tipo_formacao_academica' }),
  f({ letter: 'Y', key: 'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', group: 'formacao', label: 'Área de conhecimento', description: 'Área de Conhecimento da Formação Acadêmica', required: false, requiredWhen: { column: 'co_tipo_formacao_academica', except: ['0'], message: 'Campo obrigatório quando o tipo de formação acadêmica é diferente de 0 (Não informada).' }, kind: 'code', domain: 'area_conhecimento', hint: 'Obrigatória quando o tipo de formação não for 0 (Não informada)' }),
  f({ letter: 'Z', key: 'NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA', group: 'formacao', label: 'Instituição de ensino superior', description: 'Nome da Instituição de Ensino Superior da Formação do Profissional da Educação', required: false, kind: 'alpha', maxLength: 255, hint: 'Sequência de caracteres alfabéticos' }),
  f({ letter: 'AA', key: 'NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL', group: 'formacao', label: 'Natureza administrativa da instituição', description: 'Natureza Administrativa da Instituição de Ensino Superior da Formação do Profissional da Educação', required: false, kind: 'code', domain: 'natureza_instituicao_superior' }),
  f({ letter: 'AB', key: 'ANO_INICIO_FORMACAO_ACADEMICA', group: 'formacao', label: 'Ano de início', description: 'Ano de Início do Ensino Superior do Profissional da Educação', required: false, kind: 'year', hint: 'Ano no formato AAAA' }),
  f({ letter: 'AC', key: 'ANO_CONCLUSAO_FORMACAO_ACADEMICA', group: 'formacao', label: 'Ano de conclusão', description: 'Ano de Conclusão do Ensino Superior do Profissional da Educação', required: false, kind: 'year', hint: 'Ano no formato AAAA' }),

  f({ letter: 'AD', key: 'CO_ENTIDADE', group: 'vinculo', label: 'Código INEP da instituição', description: 'Código INEP da Instituição de Ensino ou Rede (99999999) que o Profissional da Educação está Lotado', required: true, kind: 'inep', hint: '8 dígitos' }),
  f({ letter: 'AE', key: 'CO_TIPO_VINCULO', group: 'vinculo', label: 'Tipo de vínculo empregatício', description: 'Tipo de Vínculo Empregatício com a Rede de Ensino', required: true, kind: 'code', domain: 'tipo_vinculo' }),
  f({ letter: 'AF', key: 'SITUACAO_VINCULO_PROFISSIONAL_REDE', group: 'vinculo', label: 'Situação do vínculo', description: 'Situação do Vínculo do Profissional da Educação com a Rede de Ensino', required: true, kind: 'code', domain: 'situacao_vinculo' }),
  f({ letter: 'AG', key: 'DATA_INICIO_VINCULO_PROFISSIONAL_REDE', group: 'vinculo', label: 'Data de início do vínculo', description: 'Data de Início do Vínculo do Profissional da Educação com a Rede de Ensino', required: true, kind: 'date' }),
  f({ letter: 'AH', key: 'DATA_FIM_VINCULO_PROFISSIONAL_REDE', group: 'vinculo', label: 'Data de fim do vínculo', description: 'Data do Fim do Vínculo do Profissional da educação com a Rede de Ensino', required: false, kind: 'date' }),
  f({ letter: 'AI', key: 'CO_FUNCAO', group: 'vinculo', label: 'Função exercida', description: 'Função Exercida pelo Profissional da Educação na Rede/Instituição de Ensino', required: true, kind: 'code', domain: 'funcao' }),
  f({ letter: 'AJ', key: 'DATA_INGRESSO', group: 'vinculo', label: 'Data de ingresso na função', description: 'Data de Início da Função Exercida pelo Profissional da Educação na Rede/Instituição de Ensino', required: true, kind: 'date' }),
  f({ letter: 'AK', key: 'DATA_FIM', group: 'vinculo', label: 'Data de fim da função', description: 'Data do Fim da Função Exercida pelo Profissional da Educação na Rede/Instituição de Ensino', required: false, kind: 'date' }),
  f({ letter: 'AL', key: 'CARGA_HORARIA_SEMANAL', group: 'vinculo', label: 'Carga horária semanal', description: 'Carga Horária Semanal de Trabalho do Profissional da Educação', required: false, kind: 'number', hint: 'Horas por semana' }),
  f({ letter: 'AM', key: 'PROFISSIONAL_IDENTIFICACAO_INSTITUICAO', group: 'vinculo', label: 'Identificação da matrícula', description: 'Número de Identificação (ID) da Matrícula do Profissional da Educação Gerado pela Rede/Instituição de Ensino', required: false, kind: 'digits', maxLength: 30, hint: 'Sequência de caracteres numéricos' }),
];

export const FIELD_BY_KEY: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((d) => [d.key, d]));
export const FIELD_BY_COLUMN: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((d) => [d.column, d]));
export const PROFESSIONAL_FIELDS = FIELDS.filter((d) => d.table === 'professional');
export const LINK_FIELDS = FIELDS.filter((d) => d.table === 'link');

/** Rótulo da planilha para cada célula de cabeçalho (linha 3), com asterisco dos obrigatórios */
export const headerDescription = (d: FieldDef) => `${d.description}${d.required || d.requiredWhen ? '*' : ''}`;

if (FIELDS.length !== 39) {
  throw new Error('A estrutura oficial deve possuir 39 colunas.');
}
