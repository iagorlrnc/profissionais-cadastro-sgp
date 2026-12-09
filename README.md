# SGP · Cadastro de Profissionais da Educação

Plataforma web para cadastro e gestão de profissionais da educação, baseada no modelo oficial
`planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx` (39 colunas, A–AM).

A plataforma é **multi-rede**: cada estado tem a sua rede de ensino, e os dados de uma rede ficam isolados no
banco (RLS). Cada portal tem o seu subdomínio:

| Endereço | Portal | Quem acessa |
|---|---|---|
| `dominio.com` | Página inicial com a lista das redes ativas | público |
| `<uf>.dominio.com` (ex.: `to.`, `ma.`, `sp.`) | Formulário de cadastro da rede daquele estado (5 etapas, rascunho local, protocolo e comprovante) | público |
| `consultor.dominio.com` | Painel da rede: dashboard, profissionais, vínculos, instituições, importação/exportação, relatórios, histórico, usuários e configurações da rede | administradores e operadores; cada um vê **apenas a própria rede** |
| `sgp.dominio.com` | Painel do superadministrador: redes de ensino, indicadores de todas as redes, usuários de qualquer rede, tabelas auxiliares e configurações da plataforma | somente superadministradores |

O cadastro enviado em `to.dominio.com` é gravado na rede TO; no painel `consultor`, a rede vem da conta do usuário.
Localmente o domínio é `localhost`: `http://localhost:3000`, `http://to.localhost:3000`,
`http://consultor.localhost:3000` e `http://sgp.localhost:3000` (navegadores resolvem `*.localhost` sem configuração).

Stack: Next.js 16 (App Router, Turbopack) + React 19 + TypeScript + Tailwind 4 · Supabase (Postgres, Auth, RLS, Edge Functions) ·
React Hook Form + Zod · TanStack Query · Recharts · Lucide · ExcelJS.

## Estrutura

```
supabase/
  migrations/          100 estrutura · 200 códigos oficiais e rede TO · 300 funções e gatilhos · 400 RLS · 500 visões e RPCs · 600 instituições (dependência e importação) · 700 todas as funções exercidas ativas · 800 formação acadêmica condicional e campos de código em branco = 0 · 900 arquivos do histórico de importações (bucket privado) · 1000 dependência 0 (não informada) na importação de instituições · 1100 reforços de segurança (MFA obrigatório, superadmin sem dados pessoais, histórico sem dados pessoais, limite no formulário público, retenção das planilhas)
  functions/admin-users/  criação/remoção de usuários e redefinição da verificação em duas etapas (service_role só no servidor)
  functions/purge-import-files/  retenção: remove as planilhas importadas após o prazo
  functions/_shared/cors.ts      origens permitidas (CORS e endereços de retorno dos convites)
scripts/test-db.mjs    testes do banco (migrations reais em PGlite)
app/                   rota única do Next: identifica o portal pelo host e carrega o app do navegador
src/
  lib/portal.ts        resolução de subdomínios (sgp, consultor, <uf>) e montagem de URLs entre portais
  schemas/             mapeamento das 39 colunas (fields.ts) e schemas Zod
  services/            acesso ao Supabase por módulo
  modules/             páginas do painel
  screens/             área pública e autenticação (fora de src/pages: o Next reserva esse nome)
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

> **Ordem de publicação da migração 1100 (MFA obrigatório):** publique primeiro o frontend com a tela
> `/verificacao` e só depois rode `db push`. A partir dela, sessões sem o segundo fator não leem nenhum dado
> do painel. No primeiro acesso cada usuário cadastra um aplicativo autenticador (QR Code).

### 2. Edge Functions

```bash
npx supabase functions deploy admin-users
npx supabase functions deploy purge-import-files
# OBRIGATÓRIO: origens dos painéis (sem ela as funções recusam todas as chamadas). Aceita curinga de subdomínio.
npx supabase secrets set ALLOWED_ORIGINS=https://sgp.dominio.com,https://consultor.dominio.com
# retenção das planilhas importadas (padrão 365 dias, mínimo 30) e segredo do agendamento
npx supabase secrets set IMPORT_FILES_RETENTION_DAYS=365 CRON_SECRET=<valor-aleatório-longo>
```

Agende a retenção em *Integrations → Cron* (diário): requisição `POST` para
`https://SEU-PROJETO.supabase.co/functions/v1/purge-import-files` com os cabeçalhos
`Authorization: Bearer <chave anon>` e `x-cron-secret: <CRON_SECRET>`.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já são fornecidas pelo Supabase à função.
A chave `service_role` **nunca** deve ir para o frontend.

### 3. Variáveis do frontend

Preencha o arquivo `.env.local` com a URL do projeto, a chave **anon/publishable** e o domínio base:

```
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_ROOT_DOMAIN=localhost          # em produção: dominio.com
# opcional: portal exibido em hosts fora do domínio (ex.: *.vercel.app): inicio, sgp, consultor ou a sigla de uma UF
NEXT_PUBLIC_FALLBACK_PORTAL=inicio
```

### 4. Superadministrador

As migrations já criam a rede **TO** (`to.dominio.com`, "MEC Gestão Presente - Tocantins").
O superadministrador é definido manualmente no *SQL Editor* (o usuário precisa existir em *Authentication → Users*):

```sql
-- promover um usuário já cadastrado no painel
update public.admin_users set role = 'superadmin', network_id = null
where email = 'superadmin@dominio.com';

-- ou incluir um usuário novo
insert into public.admin_users (user_id, full_name, email, role, network_id)
select id, 'Nome do Superadministrador', email, 'superadmin', null
from auth.users where email = 'superadmin@dominio.com';
```

Depois disso, em `sgp.dominio.com`: *Redes de ensino → Nova rede* (escolha a UF; a sigla vira o subdomínio) e
*Usuários e permissões* para criar o administrador de cada rede. Os demais usuários de uma rede podem ser
criados pelo administrador dela em `consultor.dominio.com`.

### 5. Autenticação (painel do Supabase)

- *Authentication → Multi-Factor*: **TOTP habilitado** (obrigatório para o painel).
- *Authentication → Providers → Email*: senha mínima de **10** caracteres, exigência de letras e números e
  **proteção contra senhas vazadas** ("Leaked password protection").
- *Authentication → Sign In / Up*: cadastro público de usuários **desativado** (contas só pelo painel).

### URLs de autenticação

Em *Authentication → URL Configuration*, informe `https://consultor.dominio.com` em **Site URL** e adicione em
**Redirect URLs** (recuperação de senha e convites):

```
https://consultor.dominio.com/redefinir-senha
https://sgp.dominio.com/redefinir-senha
http://consultor.localhost:3000/redefinir-senha
http://sgp.localhost:3000/redefinir-senha
```

### 6. Hospedagem (Vercel)

Adicione ao projeto o domínio `dominio.com` e o curinga `*.dominio.com` (o curinga exige os nameservers da
Vercel no registro do domínio). Todos os subdomínios apontam para o mesmo deploy; o portal é escolhido pelo
host de cada requisição. Configure as mesmas variáveis `NEXT_PUBLIC_*` no projeto da Vercel.

### 7. Municípios (IBGE)

As 27 UFs já vêm cadastradas. Os municípios são sincronizados com a API de localidades do IBGE em
*Tabelas auxiliares → Sincronizar com o IBGE*. Enquanto a tabela estiver vazia, o formulário consulta a
API do IBGE diretamente.

## Carga inicial a partir da planilha da rede

```bash
node scripts/gerar-sql-carga.mjs modelo-planilha/<planilha-da-rede>.xlsx carga-dados --rede=to --lote=250
```

Padroniza os dados para o modelo oficial, valida cada registro com as migrations do projeto (e a base de
municípios do IBGE) e gera `carga-dados/carga-profissionais.sql` (completo), `carga-dados/partes/` (arquivos de ~120 KB com `--lote=250`, aceitos pelo SQL Editor; execute em ordem)
e `carga-dados/relatorio-carga.csv` (ajustes e recusas por linha). Execute o SQL no *SQL Editor* do Supabase;
registros com CPF já cadastrado na mesma rede são ignorados. `--rede` é a sigla da rede de destino (padrão `to`),
que precisa existir antes da execução. A pasta `carga-dados/` e as planilhas `modelo-planilha/dados_*`
contêm dados pessoais e estão no `.gitignore`.

## Desenvolvimento

```bash
npm run dev        # servidor local com Turbopack (http://localhost:3000 e subdomínios *.localhost:3000)
npm run typecheck  # verificação de tipos
npm test           # testes de máscaras, validadores e planilhas
npm run test:db    # testes do banco: RLS, validações, importação, auditoria
npm run build      # build de produção (Next.js + Turbopack)
npm start          # serve o build de produção
```

O `vite` permanece apenas como dependência de desenvolvimento do Vitest; o app é compilado pelo Turbopack.
Para testar a leitura do modelo oficial: `MODELO_OFICIAL=/caminho/modelo.xlsx npm test`.

## Regras importantes

- **Planilha como fonte oficial**: nomes técnicos das colunas, ordem (A–AM), códigos e obrigatoriedade.
  A exportação XLSX parte do próprio arquivo `public/modelo/planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx`
  (cabeçalho, comentários e validações intactos) e grava os dados a partir da linha 4, uma linha por vínculo;
  CPF, telefone, CEP e matrícula saem como texto e as datas no formato de data do Excel.
- **Vários códigos INEP**: no formulário, "Adicionar outro código INEP" cria um vínculo para cada código, com os
  mesmos dados; na planilha gerada, cada código vira uma linha com os mesmos dados do profissional.
- **Códigos oficiais**: transcritos dos comentários da planilha. Códigos sem descrição disponível não foram
  inventados (ex.: função 13 não existe no modelo; nacionalidade lista América do Sul + 0). Como valem para
  todas as redes, só o superadministrador inclui/edita códigos em *Tabelas auxiliares*.
- **Instituições de ensino**: identificadas pelo código INEP (único por rede), com município (IBGE, da UF da rede)
  e dependência administrativa *estadual* ou *municipal*. A importação (aba *Instituições de ensino* em
  *Importação de planilhas*) usa o modelo `public/modelo/modelo-cadastro-instituicao-ensino.xlsx` (cabeçalho na
  linha 3, dados a partir da linha 4; dependência 0 Não informada, 1 Estadual ou 2 Municipal), insere ou atualiza pelo INEP e
  associa os vínculos de profissionais com o mesmo código. O município da instituição e o município de residência
  do profissional são independentes: um não altera o outro. Profissionais podem ser filtrados pela dependência
  administrativa da instituição de lotação (listagem, relatórios, estatísticas e exportação).
- **Validação no banco**: triggers validam CPF, datas, códigos e regras entre campos, inclusive para
  importações; o frontend repete as validações para dar retorno imediato.
- **Isolamento entre redes**: profissionais, vínculos, instituições, importações e histórico têm `network_id`;
  as políticas RLS e as RPCs (`SECURITY DEFINER`) só liberam a rede do usuário; o superadministrador
  vê só indicadores agregados de todas e a exportação oficial. O CPF é único por rede. O mesmo isolamento é coberto por `npm run test:db`.
- **Segurança**: RLS em todas as tabelas; o público (anon) só consegue enviar o cadastro pela RPC
  `submit_public_registration(rede, ...)`, sem leitura de dados. Perfis: *Superadministrador* (todas as redes,
  redes de ensino, tabelas auxiliares e configurações da plataforma), *Administrador* (tudo na própria rede) e
  *Operador* (consulta, cadastro, edição, importação/exportação na própria rede; sem usuários e configurações).
- **Verificação em duas etapas (MFA)**: obrigatória para todos os usuários do painel. O banco só libera dados a
  sessões `aal2`; quem perder o celular tem a verificação redefinida por um administrador em *Usuários*.
  Sessões sem atividade por 30 minutos são encerradas.
- **Superadministrador**: vê indicadores agregados de todas as redes e exporta a planilha oficial (cada exportação
  fica no histórico); não lê nem altera cadastros, vínculos ou importações das redes pela API.
- **Formulário público**: até 20 envios por hora por conexão e no máximo 5 consultas de CPF já cadastrado; o IP
  não é guardado (só um hash com sal, apagado em 2 dias).
- **LGPD**: CPF mascarado nas listagens; o histórico de alterações não guarda dados pessoais dos cadastros e é
  imutável; o operador exporta com CPF mascarado e sem contato/endereço; as planilhas importadas são removidas
  após o prazo de retenção; o rascunho do formulário público fica só no navegador (expira em 24 horas).
- **Cabeçalhos HTTP**: CSP, HSTS, Permissions-Policy, X-Frame-Options e COOP definidos em `next.config.ts`.
  A exportação CSV neutraliza fórmulas (texto iniciado por `= + - @`).

## Melhorias sugeridas

- CAPTCHA no envio público (ex.: Cloudflare Turnstile validado em Edge Function), além do limite por conexão.
