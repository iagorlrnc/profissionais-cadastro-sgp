import type { DomainKey } from '@/schemas/fields';

export type Role = 'superadmin' | 'admin' | 'operador';

export interface Network {
  id: string;
  uf_code: number;
  sigla: string;
  nome: string;
  form_enabled: boolean;
  form_notice: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface NetworkSummary {
  id: string;
  sigla: string;
  nome: string;
  uf_code: number;
  uf_nome: string;
  active: boolean;
  form_enabled: boolean;
  created_at: string;
  profissionais: number;
  vinculos: number;
  ativos: number;
  usuarios: number;
  ultimo_cadastro: string | null;
}

export interface LookupItem {
  id: string;
  domain: DomainKey;
  code: number;
  description: string;
  group_label: string | null;
  sort_order: number;
  active: boolean;
}

export interface LookupDomain {
  domain: DomainKey;
  name: string;
  source_field: string;
  multi_value: boolean;
  description: string | null;
}

export interface Uf {
  code: number;
  sigla: string;
  nome: string;
}

export interface Municipio {
  code: number;
  nome: string;
  uf_code: number;
}

export interface Professional {
  id: string;
  profissional_cpf: string;
  profissional_nome: string;
  profissional_nome_social: string | null;
  profissional_dt_nascimento: string;
  profissional_sexo: number;
  profissional_genero: number | null;
  profissional_raca_cor: number;
  profissional_quilombola: number;
  profissional_nacionalidade: number;
  profissional_telefone: string | null;
  profissional_e_mail: string | null;
  co_nivel_escolaridade: number;
  co_tipo_ensino_medio: number | null;
  natureza_instituicao_medio_profissional: number | null;
  profissional_co_uf_res: number;
  profissional_co_municipio_res: number;
  profissional_ds_logradouro_res: string | null;
  profissional_nu_endereco_res: string | null;
  profissional_bairro_res: string | null;
  profissional_cep_res: string | null;
  profissional_localizacao_geografica: number | null;
  profissional_localizacao_diferenciada: number | null;
  profissional_deficiencia: number[];
  co_tipo_formacao_academica: number;
  co_area_conhecimento_formacao_academica: number | null;
  no_instituicao_ensino_formacao_academica: string | null;
  natureza_instituicao_superior_profissional: number | null;
  ano_inicio_formacao_academica: number | null;
  ano_conclusao_formacao_academica: number | null;
  origem: 'publico' | 'admin' | 'importacao';
  /** Protocolo exibido ao finalizar o cadastro (gerado pelo banco) */
  protocolo: string;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalLink {
  id: string;
  professional_id: string;
  institution_id: string | null;
  co_entidade: string;
  co_tipo_vinculo: number;
  situacao_vinculo_profissional_rede: number;
  data_inicio_vinculo_profissional_rede: string;
  data_fim_vinculo_profissional_rede: string | null;
  co_funcao: number;
  data_ingresso: string;
  data_fim: string | null;
  carga_horaria_semanal: number | null;
  profissional_identificacao_instituicao: string | null;
  created_at: string;
  updated_at: string;
}

export interface LinkOverview extends ProfessionalLink {
  profissional_nome: string;
  profissional_cpf: string;
  instituicao_nome: string | null;
  tipo_vinculo: string | null;
  situacao_vinculo: string | null;
  funcao: string | null;
  ativo: boolean;
  protocolo: string;
  network_id: string;
  rede_sigla: string;
}

export interface ProfessionalOverview {
  id: string;
  profissional_cpf: string;
  profissional_nome: string;
  profissional_nome_social: string | null;
  profissional_telefone: string | null;
  profissional_e_mail: string | null;
  profissional_co_uf_res: number;
  profissional_co_municipio_res: number;
  municipio_nome: string;
  co_nivel_escolaridade: number;
  escolaridade: string | null;
  co_tipo_formacao_academica: number;
  formacao: string | null;
  origem: string;
  protocolo: string;
  created_at: string;
  updated_at: string;
  entidades: string[];
  /** Dependência das instituições de lotação ('nao_informada' quando a instituição não tem a informação) */
  dependencias: (DependenciaAdministrativa | 'nao_informada')[];
  tipos_vinculo: number[];
  situacoes: number[];
  total_vinculos: number;
  ativo: boolean;
  entidade_principal: string | null;
  instituicao_principal: string | null;
  co_tipo_vinculo: number | null;
  tipo_vinculo: string | null;
  situacao_vinculo_profissional_rede: number | null;
  situacao_vinculo: string | null;
  network_id: string;
  rede_sigla: string;
  rede_nome: string;
}

export type DependenciaAdministrativa = 'estadual' | 'municipal';

export const DEPENDENCIA_LABEL: Record<DependenciaAdministrativa, string> = { estadual: 'Estadual', municipal: 'Municipal' };

export interface Institution {
  id: string;
  co_entidade: string;
  nome: string | null;
  dependencia_administrativa: DependenciaAdministrativa | null;
  co_municipio: number | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InstitutionOverview extends Institution {
  municipio_nome: string | null;
  total_vinculos: number;
  vinculos_ativos: number;
  network_id: string;
  rede_sigla: string;
}

export interface AdminUser {
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  network_id: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type AuditAction = 'create' | 'update' | 'delete' | 'import' | 'export' | 'permission' | 'login' | 'settings';

export interface AuditLog {
  id: number;
  created_at: string;
  user_id: string | null;
  user_email: string | null;
  action: AuditAction;
  entity: string;
  entity_id: string | null;
  professional_id: string | null;
  summary: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
}

export interface ImportError {
  rows: number[];
  cpf: string | null;
  /** Importação de instituições: código INEP da linha */
  inep?: string | null;
  message: string;
  fields: Record<string, string> | null;
}

export interface ImportHistory {
  id: string;
  created_at: string;
  user_email: string | null;
  /** Nome de quem importou */
  user_name: string | null;
  file_name: string;
  /** Planilha enviada (bucket privado), quando guardada */
  file_path: string | null;
  /** Planilha de inconsistências (bucket privado), quando houve inconsistências */
  inconsistencias_path: string | null;
  inconsistencias_total: number;
  arquivos_removidos_em?: string | null;
  mode: 'skip' | 'update';
  kind: 'profissionais' | 'instituicoes';
  total_rows: number;
  inserted: number;
  updated: number;
  links_created: number;
  skipped: number;
  failed: number;
  status: 'concluida' | 'parcial' | 'falhou';
  errors: ImportError[];
}

export interface SystemSetting {
  key: string;
  value: unknown;
  description: string | null;
  is_public: boolean;
  updated_at: string;
}

export interface ProfessionalFilters {
  search?: string;
  municipio?: string;
  entidade?: string;
  /** Dependência administrativa da instituição de lotação */
  dependencia?: string;
  escolaridade?: string;
  situacao?: string;
  tipo_vinculo?: string;
  ativos?: boolean;
  created_from?: string;
  created_to?: string;
  /** Somente superadmin: id da rede */
  rede?: string;
}

export interface StatItem {
  code: number | string;
  label: string;
  total: number;
}

export interface ProfessionalStats {
  totals: {
    profissionais: number;
    ativos: number;
    vinculos: number;
    instituicoes: number;
    cadastros_mes: number;
    redes: number;
  };
  por_rede: StatItem[];
  por_sexo: StatItem[];
  por_genero: StatItem[];
  por_raca_cor: StatItem[];
  por_escolaridade: StatItem[];
  por_tipo_formacao: StatItem[];
  por_area_conhecimento: StatItem[];
  por_deficiencia: StatItem[];
  por_localizacao: StatItem[];
  por_tipo_vinculo: StatItem[];
  por_situacao: StatItem[];
  por_funcao: StatItem[];
  por_municipio: StatItem[];
  por_instituicao: StatItem[];
  por_faixa_etaria: StatItem[];
  por_mes: { month: string; total: number }[];
}
