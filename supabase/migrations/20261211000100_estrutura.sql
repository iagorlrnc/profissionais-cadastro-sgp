-- =============================================================================
-- SGP Profissionais da Educação — Estrutura
-- Fonte oficial: planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx (39 colunas)
-- As colunas das tabelas `professionals` e `professional_links` usam os nomes
-- técnicos da planilha em minúsculas, garantindo mapeamento 1:1 com
-- formulário, importação e exportação.
--
-- Multi-rede: cada estado é uma rede de ensino isolada (subdomínio = sigla da UF).
--   * public.networks: redes cadastradas pelo superadmin (sgp.<domínio>).
--   * Profissionais, vínculos, instituições, importações e histórico pertencem a uma rede.
--   * admin_users: administradores/operadores vinculados a uma rede; o perfil
--     "superadmin" (sem rede) enxerga e administra todas.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Funções internas (validação, gatilhos, apoio às RPCs): fora do alcance da API
create schema if not exists private;
revoke all on schema private from public;

-- -----------------------------------------------------------------------------
-- Tabelas de domínio (códigos oficiais e descrições)
-- -----------------------------------------------------------------------------
create table public.lookup_domains (
  domain       text primary key,
  name         text not null,
  source_field text not null,               -- identificador técnico da coluna na planilha
  multi_value  boolean not null default false,
  description  text
);

create table public.lookup_tables (
  id          uuid primary key default gen_random_uuid(),
  domain      text not null references public.lookup_domains(domain) on update cascade,
  code        integer not null check (code >= 0),
  description text not null check (length(trim(description)) between 1 and 300),
  group_label text,                          -- agrupamento exibido (ex.: "Dentro da sala de aula")
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (domain, code)
);
create index lookup_tables_domain_idx on public.lookup_tables (domain, sort_order);

-- UFs (código IBGE) — dado oficial e estável
create table public.ibge_ufs (
  code  smallint primary key check (code between 11 and 53),
  sigla text not null unique check (sigla ~ '^[A-Z]{2}$'),
  nome  text not null
);

-- Municípios (código IBGE) — sincronizados pelo administrador a partir da API do IBGE
create table public.ibge_municipios (
  code      integer primary key check (code between 1000000 and 9999999),
  nome      text not null,
  uf_code   smallint not null references public.ibge_ufs(code),
  synced_at timestamptz not null default now()
);
create index ibge_municipios_uf_idx on public.ibge_municipios (uf_code, nome);

-- -----------------------------------------------------------------------------
-- Redes de ensino (uma por estado; a sigla da UF é o subdomínio do formulário)
-- -----------------------------------------------------------------------------
create table public.networks (
  id           uuid primary key default gen_random_uuid(),
  uf_code      smallint not null unique references public.ibge_ufs(code),
  sigla        text not null unique check (sigla ~ '^[a-z]{2}$'),
  nome         text not null check (length(trim(nome)) between 3 and 150),
  form_enabled boolean not null default true,
  form_notice  text check (form_notice is null or length(form_notice) <= 2000),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users(id) on delete set null
);

-- -----------------------------------------------------------------------------
-- Usuários administrativos (perfis vinculados ao Supabase Auth)
--   superadmin: todas as redes (sem rede); admin e operador: uma rede
-- -----------------------------------------------------------------------------
create table public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null check (length(trim(full_name)) between 2 and 150),
  email      text not null,
  role       text not null check (role in ('superadmin', 'admin', 'operador')),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  network_id uuid references public.networks(id) on delete restrict,
  constraint admin_users_network_check check ((role = 'superadmin') = (network_id is null))
);
create unique index admin_users_email_idx on public.admin_users (lower(email));
create index admin_users_network_idx on public.admin_users (network_id);

-- -----------------------------------------------------------------------------
-- Instituições / lotações (código INEP; 99999999 = rede), únicas por rede
-- -----------------------------------------------------------------------------
create table public.institutions (
  id           uuid primary key default gen_random_uuid(),
  co_entidade  text not null check (co_entidade ~ '^[0-9]{8}$'),
  nome         text check (nome is null or length(trim(nome)) between 2 and 255),
  tipo         text not null default 'escola' check (tipo in ('escola', 'rede')),
  co_municipio integer check (co_municipio is null or co_municipio between 1000000 and 9999999),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  network_id   uuid not null references public.networks(id) on delete restrict,
  constraint institutions_network_entidade_key unique (network_id, co_entidade)
);
create index institutions_nome_trgm_idx on public.institutions using gin (nome extensions.gin_trgm_ops);
create index institutions_network_idx on public.institutions (network_id);

-- -----------------------------------------------------------------------------
-- Profissionais — colunas A..AC da planilha (identificação, endereço,
-- características pessoais e formação acadêmica). CPF único por rede.
-- Campos com máscara usam text + CHECK: a normalização (somente dígitos)
-- ocorre no gatilho de validação antes da verificação das restrições.
-- -----------------------------------------------------------------------------
create table public.professionals (
  id uuid primary key default gen_random_uuid(),

  -- Identificação & Profissional
  profissional_cpf                        text not null check (profissional_cpf ~ '^[0-9]{11}$'),
  profissional_nome                       text not null,
  profissional_nome_social                text,
  profissional_dt_nascimento              date not null,
  profissional_sexo                       integer not null,
  profissional_genero                     integer,
  profissional_raca_cor                   integer not null,
  profissional_quilombola                 integer not null,
  profissional_nacionalidade              integer not null,
  profissional_telefone                   text check (profissional_telefone ~ '^[0-9]{10,12}$'),
  profissional_e_mail                     text,
  co_nivel_escolaridade                   integer not null,
  co_tipo_ensino_medio                    integer,
  natureza_instituicao_medio_profissional integer,

  -- Endereço & Localização
  profissional_co_uf_res                  smallint not null references public.ibge_ufs(code),
  profissional_co_municipio_res           integer not null,
  profissional_ds_logradouro_res          text check (length(profissional_ds_logradouro_res) <= 1000),
  profissional_nu_endereco_res            text check (profissional_nu_endereco_res ~ '^[0-9A-Z]{1,6}$'),
  profissional_bairro_res                 text check (length(profissional_bairro_res) <= 1000),
  profissional_cep_res                    text check (profissional_cep_res ~ '^[0-9]{8}$'),
  profissional_localizacao_geografica     integer,
  profissional_localizacao_diferenciada   integer,

  -- Características pessoais & Deficiências (múltiplos códigos, separador ";" na planilha)
  profissional_deficiencia                integer[] not null,

  -- Formação acadêmica
  co_tipo_formacao_academica              integer not null,
  co_area_conhecimento_formacao_academica integer not null,
  no_instituicao_ensino_formacao_academica text,
  natureza_instituicao_superior_profissional integer,
  ano_inicio_formacao_academica           smallint,
  ano_conclusao_formacao_academica        smallint,

  -- Controle
  origem      text not null default 'admin' check (origem in ('publico', 'admin', 'importacao')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null,
  updated_by  uuid references auth.users(id) on delete set null,

  -- Protocolo exibido ao profissional: 10 primeiros caracteres do identificador, em maiúsculas
  protocolo   text generated always as (upper(substr(replace(id::text, '-', ''), 1, 10))) stored,
  network_id  uuid not null references public.networks(id) on delete restrict,

  constraint professionals_network_cpf_key unique (network_id, profissional_cpf)
);
create index professionals_nome_trgm_idx on public.professionals using gin (profissional_nome extensions.gin_trgm_ops);
create index professionals_municipio_idx on public.professionals (profissional_co_municipio_res);
create index professionals_created_idx   on public.professionals (created_at desc);
create index professionals_escolaridade_idx on public.professionals (co_nivel_escolaridade);
create index professionals_protocolo_idx on public.professionals (protocolo);
create index professionals_network_idx   on public.professionals (network_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Vínculos e lotações — colunas AD..AM da planilha (N vínculos por profissional)
-- -----------------------------------------------------------------------------
create table public.professional_links (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  institution_id  uuid references public.institutions(id) on delete restrict,

  co_entidade                            text not null check (co_entidade ~ '^[0-9]{8}$'),
  co_tipo_vinculo                        integer not null,
  situacao_vinculo_profissional_rede     integer not null,
  data_inicio_vinculo_profissional_rede  date not null,
  data_fim_vinculo_profissional_rede     date,
  co_funcao                              integer not null,
  data_ingresso                          date not null,
  data_fim                               date,
  carga_horaria_semanal                  smallint,
  profissional_identificacao_instituicao text check (profissional_identificacao_instituicao ~ '^[0-9]{1,30}$'),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  network_id uuid not null references public.networks(id) on delete restrict,  -- sempre a rede do profissional

  constraint professional_links_unique unique (professional_id, co_entidade, co_funcao, data_ingresso)
);
create index professional_links_prof_idx      on public.professional_links (professional_id);
create index professional_links_inst_idx      on public.professional_links (institution_id);
create index professional_links_entidade_idx  on public.professional_links (co_entidade);
create index professional_links_situacao_idx  on public.professional_links (situacao_vinculo_profissional_rede);
create index professional_links_tipo_idx      on public.professional_links (co_tipo_vinculo);
create index professional_links_network_idx   on public.professional_links (network_id);

-- -----------------------------------------------------------------------------
-- Auditoria, importações e configurações
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  user_id         uuid,
  user_email      text,
  action          text not null check (action in ('create','update','delete','import','export','permission','login','settings')),
  entity          text not null,
  entity_id       text,
  professional_id uuid,
  summary         text,
  old_data        jsonb,
  new_data        jsonb,
  network_id      uuid             -- sem chave estrangeira: o histórico é imutável e sobrevive à rede
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_prof_idx    on public.audit_logs (professional_id, created_at desc);
create index audit_logs_action_idx  on public.audit_logs (action, created_at desc);
create index audit_logs_network_idx on public.audit_logs (network_id, created_at desc);

create table public.import_history (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  user_id       uuid references auth.users(id) on delete set null,
  user_email    text,
  file_name     text not null,
  mode          text not null check (mode in ('skip', 'update')),
  total_rows    integer not null default 0,
  inserted      integer not null default 0,
  updated       integer not null default 0,
  links_created integer not null default 0,
  skipped       integer not null default 0,
  failed        integer not null default 0,
  status        text not null check (status in ('concluida', 'parcial', 'falhou')),
  errors        jsonb not null default '[]'::jsonb,
  network_id    uuid references public.networks(id) on delete restrict
);
create index import_history_created_idx on public.import_history (created_at desc);
create index import_history_network_idx on public.import_history (network_id, created_at desc);

create table public.system_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  is_public   boolean not null default false,   -- pode ser lido pelo formulário público
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);
