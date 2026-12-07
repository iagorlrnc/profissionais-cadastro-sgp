# SGP · Cadastro de Profissionais da Educação

Plataforma web para cadastro e gestão de profissionais da educação, baseada no modelo oficial
`planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx` (39 colunas, A–AM).

- **Área pública** (`/cadastro`): formulário em 5 etapas, rascunho local, validação completa e protocolo.
- **Painel administrativo** (`/admin`): dashboard, profissionais, vínculos, instituições, importação/exportação
  XLSX/CSV, relatórios, estatísticas, histórico de alterações, usuários, tabelas auxiliares e configurações.

Stack: React 19 + TypeScript + Vite + Tailwind 4 · Supabase (Postgres, Auth, RLS, Edge Functions) ·
React Hook Form + Zod · TanStack Query · Recharts · Lucide · ExcelJS.

## Estrutura

```
supabase/
  migrations/          esquema, códigos oficiais, triggers de validação/auditoria, RLS, views e RPCs
  functions/admin-users/  criação/remoção de usuários do painel (usa service_role só no servidor)
scripts/test-db.mjs    testes do banco (migrations reais em PGlite)
src/
  schemas/             mapeamento das 39 colunas (fields.ts) e schemas Zod
  services/            acesso ao Supabase por módulo
  modules/             páginas do painel
  pages/               área pública e autenticação
  components/          UI, formulários, tabelas, gráficos, layout
  utils/               máscaras, validadores, planilhas (importação/exportação)
```

## Configuração

### 1. Projeto Supabase

```bash
npm install
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push --remote   # aplica supabase/migrations no projeto vinculado
```

### 2. Edge Function de usuários

```bash
npx supabase functions deploy admin-users
# opcional: restringir CORS ao domínio do painel
npx supabase secrets set ALLOWED_ORIGIN=https://seu-dominio.gov.br
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já são fornecidas pelo Supabase à função.
A chave `service_role` **nunca** deve ir para o frontend.

### 3. Variáveis do frontend

Preencha o arquivo `.env.local` com a URL do projeto e a chave **anon/publishable**:

```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=...
```

### 4. Primeiro administrador

1. No painel do Supabase, em *Authentication → Users*, crie o usuário (e-mail e senha).
2. No *SQL Editor*, vincule-o como administrador:

```sql
insert into public.admin_users (user_id, full_name, email, role)
select id, 'Nome do Administrador', email, 'admin'
from auth.users where email = 'admin@seu-dominio.gov.br';
```

Os demais usuários são criados pelo próprio painel (*Usuários e permissões*).

### 5. URLs de autenticação

Em *Authentication → URL Configuration*, informe o domínio do painel em **Site URL** e adicione
`https://seu-dominio/admin/redefinir-senha` em **Redirect URLs** (recuperação de senha e convites).

### 6. Municípios (IBGE)

As 27 UFs já vêm cadastradas. Os municípios são sincronizados com a API de localidades do IBGE em
*Tabelas auxiliares → Sincronizar com o IBGE*. Enquanto a tabela estiver vazia, o formulário consulta a
API do IBGE diretamente.

## Carga inicial a partir da planilha da rede

```bash
node scripts/gerar-sql-carga.mjs modelo-planilha/<planilha-da-rede>.xlsx carga-dados --admin-email=<email-do-admin>
```

Padroniza os dados para o modelo oficial, valida cada registro com as migrations do projeto (e a base de
municípios do IBGE) e gera `carga-dados/carga-profissionais.sql` (completo), `carga-dados/partes/` (lotes menores)
e `carga-dados/relatorio-carga.csv` (ajustes e recusas por linha). Execute o SQL no *SQL Editor* do Supabase;
registros com CPF já cadastrado são ignorados. A pasta `carga-dados/` e as planilhas `modelo-planilha/dados_*`
contêm dados pessoais e estão no `.gitignore`.

## Desenvolvimento

```bash
npm run dev        # servidor local (http://localhost:5173)
npm run typecheck  # verificação de tipos
npm test           # testes de máscaras, validadores e planilhas
npm run test:db    # testes do banco: RLS, validações, importação, auditoria
npm run build      # build de produção em dist/
```

Para testar a leitura do modelo oficial: `MODELO_OFICIAL=/caminho/modelo.xlsx npm test`.

## Regras importantes

- **Planilha como fonte oficial**: nomes técnicos das colunas, ordem (A–AM), códigos e obrigatoriedade.
  A exportação XLSX parte do próprio arquivo `modelo-planilha/planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx`
  (cabeçalho, comentários e validações intactos) e grava os dados a partir da linha 4, uma linha por vínculo;
  CPF, telefone, CEP e matrícula saem como texto e as datas no formato de data do Excel.
- **Vários códigos INEP**: no formulário, "Adicionar outro código INEP" cria um vínculo para cada código, com os
  mesmos dados; na planilha gerada, cada código vira uma linha com os mesmos dados do profissional.
- **Códigos oficiais**: transcritos dos comentários da planilha. Códigos sem descrição disponível não foram
  inventados (ex.: função 13 não existe no modelo; nacionalidade lista América do Sul + 0). Administradores
  podem incluir/editar códigos em *Tabelas auxiliares*.
- **Validação no banco**: triggers validam CPF, datas, códigos e regras entre campos, inclusive para
  importações; o frontend repete as validações para dar retorno imediato.
- **Segurança**: RLS em todas as tabelas; o público (anon) só consegue enviar o cadastro pela RPC
  `submit_public_registration`, sem leitura de dados. Perfis: *Administrador* (tudo) e *Operador*
  (consulta, cadastro, edição, importação/exportação; sem usuários, tabelas e configurações).
- **LGPD**: CPF mascarado nas listagens e no histórico de alterações; o histórico é imutável.
  O rascunho do formulário público fica apenas no navegador do usuário (expira em 7 dias).

## Melhorias sugeridas

- Limitação de taxa / CAPTCHA no envio público (ex.: Cloudflare Turnstile validado em Edge Function).
- Divisão do bundle principal (`manualChunks`) para reduzir o carregamento inicial.
