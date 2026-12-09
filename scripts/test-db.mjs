// Testes das migrations em um PostgreSQL real (PGlite/WASM) simulando o ambiente
// do Supabase: papéis anon/authenticated, schema auth e auth.uid() via JWT claims.
// Uso: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite({ extensions: { pg_trgm, pgcrypto } });

let passed = 0;
let failed = 0;
const ok = (name) => { passed++; console.log(`  ✔ ${name}`); };
const fail = (name, err) => { failed++; console.log(`  ✘ ${name}\n      ${err}`); };

async function test(name, fn) {
  try { await fn(); ok(name); } catch (e) { fail(name, e?.message ?? e); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function expectError(promise, match) {
  try { await promise; } catch (e) {
    const text = `${e.code ?? ''} ${e.message ?? ''} ${e.detail ?? ''}`;
    if (match && !text.includes(match)) throw new Error(`Erro inesperado: ${text}`);
    return e;
  }
  throw new Error('Era esperado um erro, mas a operação foi aceita.');
}

function makeCpf(seed) {
  const base = String(seed).padStart(9, '0').slice(-9).split('').map(Number);
  const dv = (arr, w) => { const s = arr.reduce((a, d, i) => a + d * (w - i), 0); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  const d1 = dv(base, 10); const d2 = dv([...base, d1], 11);
  return [...base, d1, d2].join('');
}

const ADMIN = '11111111-1111-1111-1111-111111111111';
const OPER = '22222222-2222-2222-2222-222222222222';
const OUTSIDER = '33333333-3333-3333-3333-333333333333';
const ADMIN2 = '44444444-4444-4444-4444-444444444444';
const SUPER = '55555555-5555-5555-5555-555555555555';
const MA_ADMIN = '66666666-6666-6666-6666-666666666666';
const MA_OPER = '77777777-7777-7777-7777-777777777777';

let current = ['postgres'];
// Formulário público: devolve { error } em vez de lançar; nos testes, transforma em exceção.
// Cada envio vem de uma "conexão" diferente, exceto quando fixedClient está definido.
const rawQuery = db.query.bind(db);
let clientSeq = 0;
let fixedClient = null;
db.query = async (sql, params) => {
  if (!/submit_public_registration/.test(sql)) return rawQuery(sql, params);
  await rawQuery(`select set_config('request.headers', $1, false)`,
    [JSON.stringify({ 'x-forwarded-for': fixedClient ?? `10.0.${Math.floor(++clientSeq / 250)}.${clientSeq % 250}` })]);
  const r = await rawQuery(sql, params);
  const v = r.rows[0] && Object.values(r.rows[0])[0];
  if (v && v.error) { const e = new Error(v.error.message); e.code = v.error.code; e.detail = v.error.details; e.hint = v.error.hint; throw e; }
  return r;
};
async function as(role, uid, aal = 'aal2') {
  current = [role, uid, aal];
  await db.exec(`reset role;`);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [uid ? JSON.stringify({ sub: uid, role, aal }) : '']);
  await db.exec(`set role ${role};`);
}
/** Consulta como dono do banco (para conferir a auditoria sem depender da política de leitura) */
async function ownerQuery(sql, params) {
  const back = current;
  await db.exec(`reset role;`);
  try { return await db.query(sql, params); } finally { await as(...back); }
}

const prof = (cpf, extra = {}) => ({
  profissional_cpf: cpf,
  profissional_nome: 'Maria da Silva Souza',
  profissional_dt_nascimento: '1985-04-12',
  profissional_sexo: 2,
  profissional_raca_cor: 3,
  profissional_quilombola: 2,
  profissional_nacionalidade: 76,
  profissional_telefone: '63999998888',
  profissional_e_mail: 'Maria@Exemplo.com ',
  co_nivel_escolaridade: 7,
  profissional_co_uf_res: 17,
  profissional_co_municipio_res: 1721000,
  profissional_cep_res: '77.000-000',
  profissional_deficiencia: [11],
  co_tipo_formacao_academica: 2,
  co_area_conhecimento_formacao_academica: 1,
  ano_inicio_formacao_academica: 2004,
  ano_conclusao_formacao_academica: 2008,
  ...extra,
});
const link = (extra = {}) => ({
  co_entidade: '17000001',
  co_tipo_vinculo: 1,
  situacao_vinculo_profissional_rede: 1,
  data_inicio_vinculo_profissional_rede: '2010-02-01',
  co_funcao: 10,
  data_ingresso: '2010-02-01',
  carga_horaria_semanal: 40,
  profissional_identificacao_instituicao: '123456',
  ...extra,
});

console.log('▶ Preparando ambiente simulado do Supabase');
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema extensions;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  grant usage on schema auth, extensions, public to anon, authenticated, service_role;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  -- Storage (mínimo necessário, como no Supabase: RLS ativa em storage.objects)
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text not null, owner uuid default auth.uid(), created_at timestamptz default now(), unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create function storage.filename(name text) returns text language sql immutable as $$
    select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)] $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects, storage.buckets to anon, authenticated, service_role;
`);

console.log('▶ Aplicando migrations');
const dir = join(root, 'supabase', 'migrations');
for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  try { await db.exec(readFileSync(join(dir, file), 'utf8')); console.log(`  ✔ ${file}`); }
  catch (e) { console.log(`  ✘ ${file}: ${e.message}`); process.exit(1); }
}

await db.exec(`
  insert into auth.users values ('${ADMIN}','admin@teste.local'),('${OPER}','operador@teste.local'),
    ('${OUTSIDER}','outro@teste.local'),('${ADMIN2}','admin2@teste.local'),('${SUPER}','super@teste.local'),
    ('${MA_ADMIN}','admin.ma@teste.local'),('${MA_OPER}','operador.ma@teste.local');
  insert into public.networks (uf_code, sigla, nome) values (21, 'ma', 'Rede de Ensino do Maranhão');
  insert into public.admin_users (user_id, full_name, email, role, network_id) values
    ('${ADMIN}','Administrador Teste','admin@teste.local','admin',(select id from public.networks where sigla = 'to')),
    ('${OPER}','Operador Teste','operador@teste.local','operador',(select id from public.networks where sigla = 'to')),
    ('${SUPER}','Superadmin Teste','super@teste.local','superadmin',null),
    ('${MA_ADMIN}','Admin Maranhão','admin.ma@teste.local','admin',(select id from public.networks where sigla = 'ma')),
    ('${MA_OPER}','Operador Maranhão','operador.ma@teste.local','operador',(select id from public.networks where sigla = 'ma'));
`);

const cpf1 = makeCpf(123456789);
const cpf2 = makeCpf(987654321);
const cpf3 = makeCpf(111222333);
const cpf4 = makeCpf(444555666);
const NET = Object.fromEntries((await db.query(`select sigla, id from public.networks`)).rows.map((r) => [r.sigla, r.id]));

console.log('▶ Público (anon)');
await as('anon');
await test('lê tabelas de domínio', async () => {
  const r = await db.query(`select count(*)::int n from public.lookup_tables`);
  assert(r.rows[0].n > 100, 'domínios não carregados');
});
await test('não lê profissionais', () => expectError(db.query(`select * from public.professionals`), 'permission denied'));
await test('não lê histórico', () => expectError(db.query(`select * from public.audit_logs`), 'permission denied'));
await test('não lê visão de profissionais', () => expectError(db.query(`select * from public.professionals_overview`), 'permission denied'));
await test('não insere diretamente', () => expectError(db.query(`insert into public.professionals (profissional_cpf) values ('1')`), 'permission denied'));
await test('não executa RPC administrativa', () => expectError(db.query(`select public.professional_stats('{}')`), 'permission denied'));
await test('cadastro público válido', async () => {
  const r = await db.query(`select public.submit_public_registration('to', $1, $2) r`, [prof(cpf1), link()]);
  assert(r.rows[0].r.protocolo?.length === 10, 'protocolo ausente');
});
await test('impede CPF duplicado', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf1), link()]), 'CPF já possui cadastro'));
await test('rejeita CPF inválido', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof('12345678900'), link()]), 'CPF inválido'));
await test('rejeita código fora do domínio', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { profissional_sexo: 9 }), link()]), 'PROFISSIONAL_SEXO'));
await test('rejeita função inexistente (13)', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2), link({ co_funcao: 13 })]), 'CO_FUNCAO'));
await test('aceita funções reativadas (1 Docente, 15 Merendeira, 99 Outros)', async () => {
  await db.exec('begin');
  try {
    for (const [i, co] of [1, 15, 99].entries()) {
      const r = await db.query(`select public.submit_public_registration('to', $1, $2) r`, [prof(makeCpf(700000001 + i)), link({ co_funcao: co })]);
      assert(r.rows[0].r.protocolo?.length === 10, `função ${co} não aceita`);
    }
  } finally {
    await db.exec('rollback');
  }
});
await test('todas as funções do domínio oficial estão ativas', async () => {
  const r = await db.query(`select array_agg(code order by sort_order) codes from public.lookup_tables where domain = 'funcao' and active`);
  assert(JSON.stringify(r.rows[0].codes) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 11, 12, 15, 17, 14, 99]), `funções ativas: ${r.rows[0].codes}`);
});
await test('rejeita fim de vínculo antes do início', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2), link({ data_fim_vinculo_profissional_rede: '2009-01-01' })]), 'DATA_FIM_VINCULO'));
await test('formação tipo 0 aceita área e demais campos vazios', async () => {
  await db.exec('begin');
  try {
    const r = await db.query(`select public.submit_public_registration('to', $1, $2) r`, [prof(makeCpf(700000101), {
      co_tipo_formacao_academica: 0, co_area_conhecimento_formacao_academica: null, no_instituicao_ensino_formacao_academica: null,
      natureza_instituicao_superior_profissional: null, ano_inicio_formacao_academica: null, ano_conclusao_formacao_academica: null }), link()]);
    assert(r.rows[0].r.protocolo?.length === 10, 'cadastro recusado');
  } finally {
    await db.exec('rollback');
  }
});
await test('campos em branco (sexo, raça/cor, quilombola, escolaridade, deficiência, formação, vínculo) são gravados como 0', async () => {
  await db.exec('begin');
  try {
    const cpf = makeCpf(700000102);
    await db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf, { co_tipo_formacao_academica: null, co_area_conhecimento_formacao_academica: null, profissional_quilombola: null,
      profissional_sexo: null, profissional_raca_cor: null, co_nivel_escolaridade: null, profissional_deficiencia: [] }), link({ co_tipo_vinculo: null })]);
    await db.exec('set local role postgres');
    const r = await db.query(`select p.co_tipo_formacao_academica t, p.co_area_conhecimento_formacao_academica a, p.profissional_quilombola q,
        p.profissional_sexo s, p.profissional_raca_cor rc, p.co_nivel_escolaridade ne, p.profissional_deficiencia d, l.co_tipo_vinculo tv
      from public.professionals p join public.professional_links l on l.professional_id = p.id where p.profissional_cpf = $1`, [cpf]);
    const x = r.rows[0] ?? {};
    assert(x.t === 0 && x.a === null && x.q === 0 && x.s === 0 && x.rc === 0 && x.ne === 0 && JSON.stringify(x.d) === '[0]' && x.tv === 0, `gravado: ${JSON.stringify(r.rows[0])}`);
  } finally {
    await db.exec('rollback');
  }
});
await test('formação com tipo diferente de 0 exige a área de conhecimento', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { co_tipo_formacao_academica: 2, co_area_conhecimento_formacao_academica: null }), link()]), 'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA'));
await test('rejeita conclusão antes do início', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { ano_conclusao_formacao_academica: 2000 }), link()]), 'ANO_CONCLUSAO'));
await test('rejeita município de outra UF', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { profissional_co_municipio_res: 5208707 }), link()]), 'PROFISSIONAL_CO_MUNICIPIO_RES'));
await test('rejeita "Não possui" combinado com deficiência', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { profissional_deficiencia: [11, 4] }), link()]), 'PROFISSIONAL_DEFICIENCIA'));
await test('ignora campos de controle enviados pelo cliente', async () => {
  await db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf2, { origem: 'admin', id: ADMIN, created_by: ADMIN }), link()]);
});
await test('vários códigos INEP geram um vínculo cada', async () => {
  const cpf5 = makeCpf(555666777);
  await db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf5), [link(), link({ co_entidade: '17000002' }), link({ co_entidade: '17000099' })]]);
  await db.exec('reset role');
  const r = await db.query(
    `select array_agg(l.co_entidade order by l.co_entidade) e from public.professional_links l
       join public.professionals p on p.id = l.professional_id where p.profissional_cpf = $1`, [cpf5]);
  await as('anon');
  assert(JSON.stringify(r.rows[0].e) === JSON.stringify(['17000001', '17000002', '17000099']), `vínculos: ${JSON.stringify(r.rows[0].e)}`);
});
await test('rejeita códigos INEP repetidos', () => expectError(
  db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(makeCpf(666777888)), [link(), link()]]), 'repetidos'));
await test('formulário desativado bloqueia envio', async () => {
  await db.exec('reset role');
  await db.exec(`update public.system_settings set value = 'false' where key = 'public_form_enabled'`);
  await as('anon');
  await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf3), link()]), 'indisponível');
  await db.exec('reset role');
  await db.exec(`update public.system_settings set value = 'true' where key = 'public_form_enabled'`);
  await as('anon');
});

console.log('▶ Usuário autenticado sem perfil');
await as('authenticated', OUTSIDER);
await test('não vê profissionais', async () => {
  const r = await db.query(`select count(*)::int n from public.professionals`);
  assert(r.rows[0].n === 0, 'vazamento de dados');
});
await test('não salva profissional', () => expectError(db.query(`select public.save_professional(null, $1, $2)`, [prof(cpf3), link()]), 'Acesso não autorizado'));
await test('não lê histórico', () => expectError(db.query(`select count(*) from public.audit_logs`), 'permission denied'));

console.log('▶ Operador');
await as('authenticated', OPER);
let createdId;
await test('lista profissionais com dados normalizados', async () => {
  const r = await db.query(`select * from public.professionals_overview order by profissional_nome`);
  assert(r.rows.length === 3, `esperado 3, obtido ${r.rows.length}`);
  const p = r.rows.find((x) => x.profissional_cpf === cpf2);
  assert(p.origem === 'publico', 'origem foi sobrescrita pelo cliente');
  assert(p.profissional_e_mail === 'maria@exemplo.com', 'e-mail não normalizado');
  assert(p.ativo === true && p.tipo_vinculo === 'Estatutário efetivo', 'vínculo principal ausente');
});
await test('protocolo do cadastro é pesquisável', async () => {
  const r = await db.query(`select id, protocolo from public.professionals_overview where profissional_cpf = $1`, [cpf1]);
  const { id, protocolo } = r.rows[0];
  assert(protocolo === id.replace(/-/g, '').slice(0, 10).toUpperCase(), `protocolo ${protocolo}`);
  const e = await db.query(`select public.export_professionals($1, 'csv') e`, [{ search: protocolo.toLowerCase() }]);
  assert(e.rows[0].e.length === 1 && e.rows[0].e[0].PROFISSIONAL_CPF === `***.${cpf1.slice(3, 6)}.${cpf1.slice(6, 9)}-**`, 'busca por protocolo');
  await expectError(db.query(`update public.professionals set protocolo = 'X' where id = $1`, [id]), 'protocolo');
});
await test('cadastra profissional (RPC atômica)', async () => {
  const r = await db.query(`select public.save_professional(null, $1, $2) id`, [prof(cpf3, { profissional_nome: 'João Pereira' }), link({ co_entidade: '17000002', situacao_vinculo_profissional_rede: 2 })]);
  createdId = r.rows[0].id;
  assert(createdId, 'id não retornado');
});
await test('edita profissional', async () => {
  await db.query(`select public.save_professional($1, $2)`, [createdId, prof(cpf3, { profissional_nome: 'João Pereira Lima' })]);
  const r = await db.query(`select profissional_nome from public.professionals where id = $1`, [createdId]);
  assert(r.rows[0].profissional_nome === 'João Pereira Lima', 'nome não atualizado');
});
await test('impede CPF duplicado na edição', () => expectError(
  db.query(`select public.save_professional($1, $2)`, [createdId, prof(cpf1)]), 'Já existe'));
await test('adiciona segundo vínculo', async () => {
  await db.query(`select public.save_link($1, $2)`, [createdId, link({ co_entidade: '99999999', co_funcao: 14, data_ingresso: '2015-03-01' })]);
  const r = await db.query(`select count(*)::int n from public.professional_links where professional_id = $1`, [createdId]);
  assert(r.rows[0].n === 2, 'vínculo não criado');
});
await test('impede vínculo duplicado', () => expectError(
  db.query(`select public.save_link($1, $2)`, [createdId, link({ co_entidade: '99999999', co_funcao: 14, data_ingresso: '2015-03-01' })]), 'já possui vínculo'));
await test('não exclui profissional (somente admin)', async () => {
  const r = await db.query(`delete from public.professionals where id = $1`, [createdId]);
  assert(r.affectedRows === 0, 'operador conseguiu excluir');
});
await test('não altera tabelas auxiliares', async () => {
  const r = await db.query(`update public.lookup_tables set description = 'x' where domain = 'sexo' and code = 1`);
  assert(r.affectedRows === 0, 'operador alterou domínio');
});
await test('não altera configurações', async () => {
  const r = await db.query(`update public.system_settings set value = '"x"' where key = 'org_name'`);
  assert(r.affectedRows === 0, 'operador alterou configuração');
});
await test('não gerencia usuários', async () => {
  const r = await db.query(`update public.admin_users set role = 'admin' where user_id = $1`, [OPER]);
  assert(r.affectedRows === 0, 'operador alterou permissões');
});
await test('estatísticas com dados reais', async () => {
  const r = await db.query(`select public.professional_stats('{}') s`);
  const s = r.rows[0].s;
  assert(s.totals.profissionais === 4, `total ${s.totals.profissionais}`);
  assert(s.totals.ativos === 4, `ativos ${s.totals.ativos}`);
  assert(s.totals.vinculos === 7, `vínculos ${s.totals.vinculos}`);
  assert(s.por_sexo[0].label === 'Feminino', 'rótulo do domínio');
  assert(s.por_mes.length === 12, 'série mensal');
});
await test('estatísticas filtradas por situação', async () => {
  const r = await db.query(`select public.professional_stats('{"situacao": 2}') s`);
  assert(r.rows[0].s.totals.profissionais === 1, 'filtro de situação');
});
await test('exporta 39 colunas e registra no histórico', async () => {
  const r = await db.query(`select public.export_professionals('{}', 'xlsx') e`);
  const rows = r.rows[0].e;
  assert(rows.length === 7, `linhas ${rows.length}`);
  assert(Object.keys(rows[0]).length === 39, `colunas ${Object.keys(rows[0]).length}`);
  // operador: CPF mascarado e sem contato/endereço
  assert(rows.every((x) => x.PROFISSIONAL_CPF === null || /^\*\*\*\.\d{3}\.\d{3}-\*\*$/.test(x.PROFISSIONAL_CPF)), 'CPF completo na exportação do operador');
  assert(rows.every((x) => x.PROFISSIONAL_TELEFONE === null && x.PROFISSIONAL_E_MAIL === null && x.PROFISSIONAL_CEP_RES === null && x.PROFISSIONAL_DS_LOGRADOURO_RES === null), 'contato/endereço na exportação do operador');
  const a = await ownerQuery(`select count(*)::int n from public.audit_logs where action = 'export'`);
  assert(a.rows[0].n === 2, 'exportação não auditada'); // inclui a busca por protocolo
});
await test('exporta apenas uma instituição', async () => {
  const r = await db.query(`select public.export_professionals('{"entidade":"99999999"}', 'csv') e`);
  assert(r.rows[0].e.length === 1, 'filtro por instituição');
});
await test('importação com registros válidos e inválidos', async () => {
  const records = [
    { rows: [4, 5], professional: prof(cpf4, { profissional_nome: 'Ana Importada' }), links: [{ row: 4, data: link() }, { row: 5, data: link({ co_funcao: 10, data_ingresso: '2020-01-01' }) }] },
    { rows: [6], professional: prof('00000000000'), links: [{ row: 6, data: link() }] },
    { rows: [7], professional: prof(cpf1), links: [{ row: 7, data: link() }] },
  ];
  const r = await db.query(`select public.import_professionals(null, 'teste.xlsx', 'skip', $1, 4, true) r`, [JSON.stringify(records)]);
  const res = r.rows[0].r;
  assert(res.inserted === 1 && res.failed === 1 && res.skipped === 1 && res.links_created === 2, JSON.stringify(res));
  assert(res.errors[0].fields?.PROFISSIONAL_CPF, 'erro por coluna ausente');
  const h = await db.query(`select status from public.import_history`);
  assert(h.rows[0].status === 'parcial', 'status da importação');
});
await test('operador não lê o histórico (exclusivo do superadmin)', async () => {
  await expectError(db.query(`select count(*) from public.audit_logs`), 'permission denied');
  await expectError(db.query(`select public.audit_log_page()`), 'superadministrador');
});
await test('histórico não grava dados pessoais (nem CPF mascarado, nem nome)', async () => {
  const r = await ownerQuery(`select summary, new_data from public.audit_logs where entity = 'professionals' order by id`);
  const txt = JSON.stringify(r.rows);
  assert(r.rows.length > 0, 'sem registros');
  assert(!txt.includes('Maria') && !txt.includes(cpf1) && !txt.includes(cpf1.slice(3, 6) + '.' + cpf1.slice(6, 9)) && !txt.includes('63999998888'), 'dado pessoal no histórico');
  assert(r.rows[0].new_data.profissional_cpf === '[protegido]' && /protocolo [0-9A-F]{10}/.test(r.rows[0].summary), JSON.stringify(r.rows[0]));
});
await test('histórico é imutável', () => expectError(db.query(`delete from public.audit_logs`), 'permission denied'));

console.log('▶ Administrador');
await as('authenticated', ADMIN);
await test('não altera o próprio perfil', () => expectError(
  db.query(`update public.admin_users set role = 'operador' where user_id = $1`, [ADMIN]), 'próprio perfil'));
await test('não altera tabela auxiliar da plataforma (somente superadmin)', () => expectError(
  db.query(`insert into public.lookup_tables (domain, code, description) values ('nacionalidade', 620, 'Portugal')`), 'row-level security'));
await test('gerencia permissões (com auditoria)', async () => {
  await db.query(`insert into public.admin_users (user_id, full_name, email, role, network_id) values ($1, 'Admin Dois', 'admin2@teste.local', 'admin', $2)`, [ADMIN2, NET.to]);
  await db.query(`update public.admin_users set role = 'admin' where user_id = $1`, [OPER]);
  await db.query(`update public.admin_users set role = 'operador' where user_id = $1`, [OPER]);
  const r = await ownerQuery(`select count(*)::int n from public.audit_logs where action = 'permission'`);
  assert(r.rows[0].n >= 3, 'permissões não auditadas');
});
await test('exclui profissional e vínculos em cascata', async () => {
  const r = await db.query(`delete from public.professionals where id = $1`, [createdId]);
  assert(r.affectedRows === 1, 'exclusão falhou');
  const l = await db.query(`select count(*)::int n from public.professional_links where professional_id = $1`, [createdId]);
  assert(l.rows[0].n === 0, 'vínculos órfãos');
});
await test('histórico protegido mesmo para admin', () => expectError(
  db.query(`update public.audit_logs set summary = 'x'`), 'permission denied'));
await test('owner também não altera histórico', async () => {
  await db.exec('reset role');
  await expectError(db.query(`update public.audit_logs set summary = 'x'`), 'não pode ser modificado');
});
await test('mantém ao menos um administrador ativo', async () => {
  await db.exec('reset role');
  await db.query(`update public.admin_users set active = false where user_id = $1`, [ADMIN2]);
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  await expectError(db.query(`delete from public.admin_users where user_id = $1`, [ADMIN]), 'ao menos um administrador');
});

// -----------------------------------------------------------------------------
console.log('▶ Isolamento entre redes');
let toProfId;
let maProfId;
await db.exec('reset role');
toProfId = (await db.query(`select id from public.professionals where profissional_cpf = $1`, [cpf1])).rows[0].id;

await as('anon');
await test('formulário de outra rede aceita o mesmo CPF (único por rede)', async () => {
  const r = await db.query(`select public.submit_public_registration('ma', $1, $2) r`,
    [prof(cpf1, { profissional_nome: 'Maria Maranhense', profissional_co_uf_res: 21, profissional_co_municipio_res: 2111300 }), link({ co_entidade: '21000001' })]);
  assert(r.rows[0].r.rede === 'Rede de Ensino do Maranhão', 'rede do cadastro');
  await db.exec('reset role');
  maProfId = (await db.query(`select id from public.professionals where network_id = $1`, [NET.ma])).rows[0].id;
  const l = await db.query(`select network_id from public.professional_links where professional_id = $1`, [maProfId]);
  assert(l.rows[0].network_id === NET.ma, 'vínculo herdou a rede do profissional');
  await as('anon');
});
await test('rede inexistente é recusada', () => expectError(
  db.query(`select public.submit_public_registration('xx', $1, $2)`, [prof(makeCpf(202020202)), link()]), 'Rede de ensino não encontrada'));
await test('formulário desativado só na rede MA', async () => {
  await db.exec('reset role');
  await db.exec(`update public.networks set form_enabled = false where sigla = 'ma'`);
  await as('anon');
  await expectError(db.query(`select public.submit_public_registration('ma', $1, $2)`,
    [prof(makeCpf(303030303), { profissional_co_uf_res: 21, profissional_co_municipio_res: 2111300 }), link()]), 'indisponível');
  await db.exec('reset role');
  await db.exec(`update public.networks set form_enabled = true where sigla = 'ma'`);
  await as('anon');
});
await test('anônimo lê apenas redes ativas (sem dados pessoais)', async () => {
  const r = await db.query(`select sigla from public.networks order by sigla`);
  assert(r.rows.map((x) => x.sigla).join(',') === 'ma,to', JSON.stringify(r.rows));
});

await as('authenticated', MA_ADMIN);
await test('admin MA vê apenas profissionais da própria rede', async () => {
  const r = await db.query(`select count(*)::int n, bool_and(network_id = $1) so from public.professionals_overview`, [NET.ma]);
  assert(r.rows[0].n === 1 && r.rows[0].so, `vê ${r.rows[0].n}`);
  const t = await db.query(`select count(*)::int n from public.professionals`);
  assert(t.rows[0].n === 1, 'tabela base vaza');
  const l = await db.query(`select count(*)::int n from public.links_overview`);
  assert(l.rows[0].n === 1, `vínculos ${l.rows[0].n}`);
});
await test('estatísticas e exportação limitadas à rede MA', async () => {
  const s = (await db.query(`select public.professional_stats('{}') s`)).rows[0].s;
  assert(s.totals.profissionais === 1 && s.totals.instituicoes === 1, JSON.stringify(s.totals));
  const e = (await db.query(`select public.export_professionals('{}', 'csv') e`)).rows[0].e;
  assert(e.length === 1 && e[0].PROFISSIONAL_NOME === 'Maria Maranhense', `exportou ${e.length}`);
  const forged = (await db.query(`select public.export_professionals($1, 'csv') e`, [{ rede: NET.to }])).rows[0].e;
  assert(forged.length === 0, 'filtro de rede forjado vazou dados');
});
await test('não lê nem altera profissional de outra rede', async () => {
  await expectError(db.query(`select public.save_professional($1, $2)`, [toProfId, prof(cpf1)]), 'não encontrado');
  await expectError(db.query(`select public.save_link($1, $2)`, [toProfId, link({ co_entidade: '21000009' })]), 'não encontrado');
  const u = await db.query(`update public.professionals set profissional_nome = 'Invasor' where id = $1`, [toProfId]);
  const d = await db.query(`delete from public.professionals where id = $1`, [toProfId]);
  assert(u.affectedRows === 0 && d.affectedRows === 0, 'alterou dados de outra rede');
});
await test('não grava profissional na rede de outro estado', () => expectError(
  db.query(`insert into public.professionals (network_id, profissional_cpf) values ($1, '1')`, [NET.to]), ''));
await test('existing_cpfs não revela CPFs de outra rede', async () => {
  const r = await db.query(`select public.existing_cpfs($1) c`, [[cpf2, cpf1]]);
  assert(JSON.stringify(r.rows[0].c) === JSON.stringify([cpf1]), JSON.stringify(r.rows[0].c));
});
await test('admin da rede não lê o histórico; importações e instituições só da própria rede', async () => {
  await expectError(db.query(`select count(*) from public.audit_logs`), 'permission denied');
  await expectError(db.query(`select public.audit_log_page()`), 'superadministrador');
  const h = await db.query(`select count(*)::int n from public.import_history`);
  const i = await db.query(`select count(*)::int n from public.institutions_overview where network_id <> $1`, [NET.ma]);
  assert(h.rows[0].n === 0 && i.rows[0].n === 0, `import ${h.rows[0].n}, inst ${i.rows[0].n}`);
});
await test('usuários: vê e gerencia apenas a própria rede', async () => {
  const r = await db.query(`select count(*)::int n from public.admin_users`);
  assert(r.rows[0].n === 2, `vê ${r.rows[0].n} usuários`);
  await expectError(db.query(`insert into public.admin_users (user_id, full_name, email, role, network_id)
    values ($1, 'Outro', 'outro@teste.local', 'admin', $2)`, [OUTSIDER, NET.to]), 'row-level security');
  await expectError(db.query(`insert into public.admin_users (user_id, full_name, email, role, network_id)
    values ($1, 'Outro', 'outro@teste.local', 'superadmin', null)`, [OUTSIDER]), 'row-level security');
  const u = await db.query(`update public.admin_users set active = false where user_id = $1`, [ADMIN]);
  assert(u.affectedRows === 0, 'desativou admin de outra rede');
  await expectError(db.query(`update public.admin_users set role = 'superadmin', network_id = null where user_id = $1`, [MA_OPER]), 'row-level security');
});
await test('edita o nome da própria rede, mas não sigla/UF/situação nem outra rede', async () => {
  await db.query(`update public.networks set nome = 'Secretaria de Educação do Maranhão' where id = $1`, [NET.ma]);
  await expectError(db.query(`update public.networks set active = false where id = $1`, [NET.ma]), 'superadministrador');
  const o = await db.query(`update public.networks set nome = 'Invadida' where id = $1`, [NET.to]);
  assert(o.affectedRows === 0, 'alterou outra rede');
});
await test('não acessa o resumo do superadmin', () => expectError(db.query(`select public.network_summary()`), 'superadministrador'));

await as('authenticated', OPER);
await test('operador TO não vê o cadastro do MA', async () => {
  const r = await db.query(`select count(*)::int n from public.professionals where network_id = $1`, [NET.ma]);
  const p = await db.query(`select count(*)::int n from public.professionals_overview where profissional_nome = 'Maria Maranhense'`);
  assert(r.rows[0].n === 0 && p.rows[0].n === 0, 'vazamento entre redes');
});

await as('authenticated', SUPER);
await test('superadmin lê o histórico de todas as redes, sem dados pessoais (inclusive registros antigos)', async () => {
  await expectError(db.query(`select count(*) from public.audit_logs`), 'permission denied');
  // registro gravado antes da migração de segurança (com nome e CPF mascarado)
  await ownerQuery(`insert into public.audit_logs (action, entity, entity_id, summary, new_data)
    values ('create', 'professionals', gen_random_uuid()::text, 'Cadastro de profissional: Fulano Antigo',
            '{"profissional_nome":"Fulano Antigo","profissional_cpf":"***.456.789-**","origem":"publico"}')`);
  const p = (await db.query(`select public.audit_log_page(null, null, null, null, 0, 100) p`)).rows[0].p;
  const txt = JSON.stringify(p.rows);
  assert(p.total > 10 && p.rows.length === Math.min(100, p.total), `total ${p.total}`);
  assert(!txt.includes('Fulano') && !txt.includes('456.789') && !txt.includes('Maria'), 'dado pessoal exibido');
  const antigo = p.rows.find((x) => x.summary === 'Cadastro de profissional');
  assert(antigo && antigo.new_data.origem === 'publico' && antigo.new_data.profissional_nome === '[protegido]', JSON.stringify(antigo));
  const f = (await db.query(`select public.audit_log_page('export', 'admin', null, null, 0, 10) p`)).rows[0].p;
  assert(f.total >= 1 && f.rows.every((x) => x.action === 'export'), 'filtros');
});
await test('superadmin não lê cadastros, vínculos nem importações pela API', async () => {
  for (const t of ['professionals', 'professional_links', 'professionals_overview', 'links_overview', 'import_history']) {
    const n = (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n;
    assert(n === 0, `${t}: ${n} linhas`);
  }
  const u = await db.query(`update public.professionals set profissional_nome = 'X'`);
  assert(u.affectedRows === 0, 'superadmin alterou cadastro');
  // nem pelas funções de edição (que rodam com privilégio do sistema)
  const anyId = (await ownerQuery(`select id from public.professionals limit 1`)).rows[0].id;
  await expectError(db.query(`select public.save_professional($1, $2, null)`, [anyId, prof(cpf1, { profissional_nome: 'Alterado Pelo Super' })]), 'não encontrado');
  await expectError(db.query(`select public.save_link($1, $2)`, [anyId, link({ co_entidade: '17000002' })]), 'não encontrado');
  const n = (await ownerQuery(`select count(*)::int n from public.professionals where profissional_nome = 'Alterado Pelo Super'`)).rows[0].n;
  assert(n === 0, 'superadmin alterou cadastro pela função');
});
await test('superadmin exporta a planilha oficial (registrada no histórico)', async () => {
  const rows = (await db.query(`select public.export_professionals('{}', 'xlsx') e`)).rows[0].e;
  assert(rows.length > 0 && /^\d{11}$/.test(rows[0].PROFISSIONAL_CPF), 'exportação do superadmin');
});
await test('superadmin vê todas as redes (indicadores agregados)', async () => {
  const s = (await db.query(`select public.professional_stats('{}') s`)).rows[0].s;
  assert(s.totals.redes === 2 && s.por_rede.length === 2, JSON.stringify(s.por_rede));
  const f = (await db.query(`select public.professional_stats($1) s`, [{ rede: NET.ma }])).rows[0].s;
  assert(f.totals.profissionais === 1, 'filtro por rede');
  const n = (await db.query(`select public.network_summary() n`)).rows[0].n;
  assert(n.length === 2 && n.find((x) => x.sigla === 'ma').profissionais === 1, JSON.stringify(n));
});
await test('superadmin cria rede com a sigla da UF', async () => {
  await db.query(`insert into public.networks (uf_code, sigla, nome) values (35, 'SP', 'Rede de Ensino de São Paulo')`);
  const r = await db.query(`select sigla from public.networks where uf_code = 35`);
  assert(r.rows[0].sigla === 'sp', 'sigla normalizada');
  await expectError(db.query(`insert into public.networks (uf_code, sigla, nome) values (31, 'xx', 'Rede MG')`), 'sigla da UF');
  await expectError(db.query(`insert into public.networks (uf_code, sigla, nome) values (35, 'sp', 'Duplicada')`), 'unique');
});
await test('superadmin cria administrador para a rede nova', async () => {
  await db.query(`insert into public.admin_users (user_id, full_name, email, role, network_id) values ($1, 'Admin SP', 'outro@teste.local', 'admin',
    (select id from public.networks where sigla = 'sp'))`, [OUTSIDER]);
  await expectError(db.query(`update public.admin_users set network_id = null where user_id = $1`, [OUTSIDER]), 'admin_users_network_check');
});
await test('superadmin não cadastra profissional sem rede', () => expectError(
  db.query(`select public.save_professional(null, $1, $2)`, [prof(makeCpf(404040404)), link()]), 'painel da rede'));
await test('superadmin altera tabela auxiliar (com auditoria global)', async () => {
  await db.query(`insert into public.lookup_tables (domain, code, description) values ('nacionalidade', 620, 'Portugal')`);
  const r = await ownerQuery(`select network_id from public.audit_logs where entity = 'lookup_tables' order by id desc limit 1`);
  assert(r.rows[0].network_id === null, 'alteração global atribuída a uma rede');
});
await test('admin da rede nova não vê dados de TO nem MA', async () => {
  await as('authenticated', OUTSIDER);
  const r = await db.query(`select count(*)::int n from public.professionals_overview`);
  await expectError(db.query(`select count(*) from public.audit_logs`), 'permission denied');
  assert(r.rows[0].n === 0, `vê ${r.rows[0].n} profissionais`);
});
await test('mantém ao menos um superadmin ativo', async () => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  await expectError(db.query(`delete from public.admin_users where user_id = $1`, [SUPER]), 'superadministrador');
});

console.log('▶ Instituições: dependência administrativa e importação');
const instRec = (row, co_entidade, nome, co_municipio, dependencia) => ({ row, co_entidade, nome, co_municipio, dependencia });
await test('dependência aceita apenas estadual ou municipal', async () => {
  await as('authenticated', ADMIN);
  await expectError(db.query(`insert into public.institutions (co_entidade, nome, dependencia_administrativa) values ('17999990', 'Escola X', 'federal')`), 'dependencia_administrativa');
  await db.query(`insert into public.institutions (co_entidade, nome, dependencia_administrativa, co_municipio) values ('17999991', 'Escola Manual', 'municipal', 1721000)`);
  const r = await db.query(`select dependencia_administrativa d, network_id from public.institutions where co_entidade = '17999991'`);
  assert(r.rows[0].d === 'municipal' && r.rows[0].network_id === NET.to, JSON.stringify(r.rows[0]));
});
await test('município da instituição precisa ser da UF da rede', () => expectError(
  db.query(`insert into public.institutions (co_entidade, nome, co_municipio) values ('17999992', 'Escola Y', 2111300)`), 'UF da rede'));
await test('vínculo com INEP novo registra a instituição sem dependência', async () => {
  const r = await db.query(`select nome, dependencia_administrativa d from public.institutions where co_entidade = '17000001' and network_id = $1`, [NET.to]);
  assert(r.rows.length === 1 && r.rows[0].d === null, JSON.stringify(r.rows));
});
let instImport;
await test('importa planilha de instituições: insere, atualiza e rejeita linhas inválidas', async () => {
  const r = await db.query(`select public.import_institutions(null, 'instituicoes.xlsx', $1, 4, true) r`, [JSON.stringify([
    instRec(4, '17010535', 'Colégio Estadual São Pedro', 1721000, 'estadual'),
    instRec(5, '17000001', 'Escola Municipal Vinculada', 1721000, 'municipal'),
    instRec(6, '17010536', 'Escola de Outra UF', 2111300, 'estadual'),
    instRec(7, '17010537', 'Escola Sem Dependência', 1721000, 'federal'),
  ])]);
  instImport = r.rows[0].r;
  assert(instImport.inserted === 1 && instImport.updated === 1 && instImport.failed === 2, JSON.stringify(instImport));
  assert(instImport.links_created >= 1, 'não contou os profissionais vinculados');
  const rows = instImport.errors.map((e) => e.rows[0]).sort();
  assert(rows.join() === '6,7', JSON.stringify(instImport.errors));
  assert(instImport.errors.some((e) => e.fields?.CO_MUNICIPIO) && instImport.errors.some((e) => e.fields?.DEPENDENCIA), 'erros sem campo');
});
await test('histórico e auditoria da importação de instituições', async () => {
  const h = await db.query(`select kind, status, inserted, updated, failed from public.import_history where id = $1`, [instImport.import_id]);
  assert(h.rows[0].kind === 'instituicoes' && h.rows[0].status === 'parcial', JSON.stringify(h.rows[0]));
  const a = await ownerQuery(`select summary from public.audit_logs where entity = 'import_history' and entity_id = $1`, [instImport.import_id]);
  assert(a.rows.length === 1 && a.rows[0].summary.includes('instituições'), JSON.stringify(a.rows));
});
await test('dependência 0 (não informada) é aceita e fica sem dependência; vazia é recusada', async () => {
  const r = await db.query(`select public.import_institutions(null, 'nao-informada.xlsx', $1, 2, true) r`, [JSON.stringify([
    instRec(4, '17010538', 'Escola Dependência Não Informada', 1721000, 'nao_informada'),
    instRec(5, '17010539', 'Escola Dependência Vazia', 1721000, ''),
  ])]);
  const s = r.rows[0].r;
  assert(s.inserted === 1 && s.failed === 1 && s.errors[0].rows[0] === 5 && s.errors[0].fields?.DEPENDENCIA, JSON.stringify(s));
  const i = await db.query(`select dependencia_administrativa d from public.institutions where co_entidade = '17010538'`);
  assert(i.rows.length === 1 && i.rows[0].d === null, JSON.stringify(i.rows));
  const v = await db.query(`select count(*)::int n from public.institutions where co_entidade = '17010539'`);
  assert(v.rows[0].n === 0, 'instituição com dependência vazia foi gravada');
});
await test('vínculos com o mesmo INEP passam a exibir a instituição importada', async () => {
  const r = await db.query(`select distinct instituicao_nome from public.links_overview where co_entidade = '17000001'`);
  assert(r.rows.length === 1 && r.rows[0].instituicao_nome === 'Escola Municipal Vinculada', JSON.stringify(r.rows));
  const i = await db.query(`select municipio_nome, dependencia_administrativa, total_vinculos from public.institutions_overview where co_entidade = '17000001'`);
  assert(i.rows[0].dependencia_administrativa === 'municipal' && i.rows[0].total_vinculos > 0, JSON.stringify(i.rows[0]));
});
await test('filtro por dependência da lotação, sem alterar o município de residência', async () => {
  const ov = await db.query(`select count(*)::int n from public.professionals_overview where 'municipal' = any(dependencias)`);
  assert(ov.rows[0].n > 0, 'visão sem município/dependência da lotação');
  const count = async (f) => (await ownerQuery(`select count(*)::int n from private.filtered_professionals($1)`, [JSON.stringify(f)])).rows[0].n;
  const dep = await count({ dependencia: 'municipal' });
  const est = await count({ dependencia: 'estadual' });
  const nao = await count({ dependencia: 'nao_informada' });
  assert(dep > 0 && est === 0 && nao > 0, JSON.stringify({ dep, est, nao }));
  const ovNao = await db.query(`select count(*)::int n from public.professionals_overview where 'nao_informada' = any(dependencias)`);
  assert(ovNao.rows[0].n === nao, `visão ${ovNao.rows[0].n} x filtro ${nao}`);
  const res = await db.query(`select count(*)::int n from public.professionals where profissional_co_municipio_res <> 1721000`);
  assert(res.rows[0].n === 0, 'a importação de instituições alterou o município de residência');
  const s = await db.query(`select public.professional_stats($1) r`, [JSON.stringify({ dependencia: 'municipal' })]);
  assert(s.rows[0].r.totals.profissionais === dep, JSON.stringify(s.rows[0].r.totals));
});
await test('reimportação atualiza sem duplicar', async () => {
  const r = await db.query(`select public.import_institutions(null, 'instituicoes.xlsx', $1, 1, true) r`, [JSON.stringify([
    instRec(4, '17010535', 'Colégio Estadual São Pedro II', 1721000, 'estadual')])]);
  assert(r.rows[0].r.inserted === 0 && r.rows[0].r.updated === 1, JSON.stringify(r.rows[0].r));
  const c = await db.query(`select count(*)::int n, max(nome) nome from public.institutions where co_entidade = '17010535'`);
  assert(c.rows[0].n === 1 && c.rows[0].nome === 'Colégio Estadual São Pedro II', JSON.stringify(c.rows[0]));
});
await test('código IBGE inexistente é recusado quando os municípios estão sincronizados', async () => {
  await ownerQuery(`insert into public.ibge_municipios (code, nome, uf_code) values (1721000, 'Palmas', 17) on conflict do nothing`);
  const r = await db.query(`select public.import_institutions(null, 'x.xlsx', $1, 1, true) r`, [JSON.stringify([
    instRec(4, '17010538', 'Escola Teste', 1799999, 'estadual')])]);
  assert(r.rows[0].r.failed === 1 && r.rows[0].r.errors[0].message.includes('não encontrado'), JSON.stringify(r.rows[0].r));
  await ownerQuery(`delete from public.ibge_municipios where code = 1721000`);
});
await test('importação de instituições é isolada por rede', async () => {
  await as('authenticated', MA_ADMIN);
  const r = await db.query(`select public.import_institutions(null, 'ma.xlsx', $1, 1, true) r`, [JSON.stringify([
    instRec(4, '17010535', 'Escola Homônima MA', 2111300, 'municipal')])]);
  assert(r.rows[0].r.inserted === 1, JSON.stringify(r.rows[0].r));
  const v = await db.query(`select count(*)::int n from public.institutions where co_entidade = '17010535'`);
  assert(v.rows[0].n === 1, `MA enxerga ${v.rows[0].n} instituições com o código`);
  await expectError(db.query(`select public.import_institutions($1, 'x.xlsx', '[]', 0, true)`, [instImport.import_id]), 'não encontrada');
});
await test('superadmin e anônimo não importam instituições', async () => {
  await as('authenticated', SUPER);
  await expectError(db.query(`select public.import_institutions(null, 'x.xlsx', '[]', 0, true)`), 'painel da rede');
  await as('anon');
  await expectError(db.query(`select public.import_institutions(null, 'x.xlsx', '[]', 0, true)`), 'permission denied');
});

console.log('▶ Arquivos da importação (planilha enviada e inconsistências)');
let toNet;
const objPath = (net, id, f) => `${net}/${id}/${f}`;
await test('histórico registra o nome de quem importou', async () => {
  await as('authenticated', ADMIN);
  toNet = (await db.query('select public.current_network_id() n')).rows[0].n;
  const r = await db.query('select user_name from public.import_history where id = $1', [instImport.import_id]);
  const nome = (await ownerQuery('select full_name from public.admin_users where user_id = $1', [ADMIN])).rows[0].full_name;
  assert(r.rows[0]?.user_name === nome, `user_name: ${r.rows[0]?.user_name}`);
});
await test('quem importou envia a planilha e as inconsistências da própria importação', async () => {
  await as('authenticated', ADMIN);
  for (const f of ['planilha.xlsx', 'inconsistencias.xlsx']) {
    await db.query(`insert into storage.objects (bucket_id, name) values ('importacoes', $1)`, [objPath(toNet, instImport.import_id, f)]);
  }
  const h = (await db.query('select * from public.register_import_files($1, 7)', [instImport.import_id])).rows[0];
  assert(h.file_path === objPath(toNet, instImport.import_id, 'planilha.xlsx'), JSON.stringify(h));
  assert(h.inconsistencias_path === objPath(toNet, instImport.import_id, 'inconsistencias.xlsx') && h.inconsistencias_total === 7, JSON.stringify(h));
});
await test('envio recusado: outro nome de arquivo, outra rede ou importação de outro usuário', async () => {
  await as('authenticated', ADMIN);
  await expectError(db.query(`insert into storage.objects (bucket_id, name) values ('importacoes', $1)`, [objPath(toNet, instImport.import_id, 'outro.xlsx')]), 'row-level security');
  const maNet = (await ownerQuery(`select id from public.networks where sigla = 'ma'`)).rows[0].id;
  await expectError(db.query(`insert into storage.objects (bucket_id, name) values ('importacoes', $1)`, [objPath(maNet, instImport.import_id, 'planilha.xlsx')]), 'row-level security');
  await as('authenticated', OPER);
  await expectError(db.query(`insert into storage.objects (bucket_id, name) values ('importacoes', $1)`, [objPath(toNet, crypto.randomUUID(), 'planilha.xlsx')]), 'row-level security');
  await expectError(db.query('select public.register_import_files($1)', [instImport.import_id]), 'não encontrada');
});
await test('arquivos: a rede baixa; outra rede, superadmin e anônimo não', async () => {
  const count = async () => (await db.query(`select count(*)::int n from storage.objects where bucket_id = 'importacoes'`)).rows[0].n;
  await as('authenticated', OPER);
  assert(await count() === 2, 'operador da rede não vê os arquivos');
  await as('authenticated', MA_ADMIN);
  assert(await count() === 0, 'outra rede vê os arquivos');
  await as('authenticated', SUPER);
  assert(await count() === 0, 'superadmin vê os arquivos');
  await as('anon');
  assert(await count() === 0, 'anônimo vê os arquivos');
});
await test('arquivos do histórico não podem ser alterados nem apagados', async () => {
  await as('authenticated', ADMIN);
  await db.query(`delete from storage.objects where bucket_id = 'importacoes'`);
  await db.query(`update storage.objects set name = name || '.x' where bucket_id = 'importacoes'`);
  const n = (await ownerQuery(`select count(*)::int n from storage.objects where bucket_id = 'importacoes' and name like '%.xlsx'`)).rows[0].n;
  assert(n === 2, `restaram ${n} arquivos`);
  // Registrar de novo não sobrescreve
  const h = (await db.query('select * from public.register_import_files($1, 99)', [instImport.import_id])).rows[0];
  assert(h.inconsistencias_total === 7, JSON.stringify(h));
});

console.log('▶ Reforços de segurança');
await test('sessão sem o segundo fator (aal1) não acessa nada do painel', async () => {
  await as('authenticated', ADMIN, 'aal1');
  const flags = (await db.query(`select public.is_staff() s, public.is_admin() a, public.current_network_id() n`)).rows[0];
  assert(flags.s === false && flags.a === false && flags.n === null, JSON.stringify(flags));
  for (const t of ['professionals', 'professional_links', 'professionals_overview', 'import_history']) {
    const n = (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n;
    assert(n === 0, `${t}: ${n} linhas com aal1`);
  }
  const files = (await db.query(`select count(*)::int n from storage.objects where bucket_id = 'importacoes'`)).rows[0].n;
  assert(files === 0, 'arquivos visíveis com aal1');
  await expectError(db.query(`select public.export_professionals('{}', 'xlsx')`), 'Acesso não autorizado');
  await expectError(db.query(`select public.save_professional(null, $1, $2)`, [prof(makeCpf(515151515)), link()]), 'Acesso não autorizado');
  // o próprio perfil continua legível (a tela sabe que precisa pedir o segundo fator)
  const me = (await db.query(`select role from public.admin_users where user_id = $1`, [ADMIN])).rows;
  assert(me.length === 1 && me[0].role === 'admin', 'perfil próprio');
  await as('authenticated', SUPER, 'aal1');
  await expectError(db.query(`select public.network_summary()`), 'superadministrador');
  await expectError(db.query(`select public.audit_log_page()`), 'superadministrador');
});
await test('municípios do IBGE: administrador de rede não altera; superadmin sim', async () => {
  await as('authenticated', MA_ADMIN);
  await expectError(db.query(`insert into public.ibge_municipios (code, nome, uf_code) values (1799999, 'Teste', 17)`), 'row-level security');
  const u = await db.query(`update public.ibge_municipios set nome = 'X' where code = 1721000`);
  const d = await db.query(`delete from public.ibge_municipios where code = 1721000`);
  assert(u.affectedRows === 0 && d.affectedRows === 0, 'administrador alterou município');
  await as('authenticated', SUPER);
  await db.query(`insert into public.ibge_municipios (code, nome, uf_code) values (1799999, 'Teste', 17)`);
  const s = await db.query(`delete from public.ibge_municipios where code = 1799999`);
  assert(s.affectedRows === 1, 'superadmin não altera município');
});
await test('formulário público: limite de CPFs já cadastrados por conexão (consulta em massa)', async () => {
  await as('anon');
  fixedClient = '203.0.113.7';
  try {
    for (let i = 0; i < 5; i++) {
      await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf1), link()]), 'CPF já possui cadastro');
    }
    await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(cpf1), link()]), 'Muitas tentativas');
    await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(makeCpf(818181818)), link()]), 'Muitas tentativas');
  } finally { fixedClient = null; }
  // outra conexão continua enviando normalmente
  const r = await db.query(`select public.submit_public_registration('to', $1, $2) r`, [prof(makeCpf(818181818)), link()]);
  assert(r.rows[0].r.protocolo, 'envio legítimo bloqueado');
  const raw = JSON.stringify((await ownerQuery(`select * from private.public_form_attempts`)).rows);
  assert(!raw.includes('203.0.113.7'), 'IP guardado em claro');
});
await test('formulário público: limite de 20 envios por hora por conexão', async () => {
  await as('anon');
  fixedClient = '198.51.100.9';
  try {
    for (let i = 0; i < 20; i++) {
      await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof('12345678900'), link()]), 'CPF inválido');
    }
    await expectError(db.query(`select public.submit_public_registration('to', $1, $2)`, [prof(makeCpf(828282828)), link()]), 'Muitas tentativas');
  } finally { fixedClient = null; }
});
await test('formulário público: erros internos não são repassados ao público', async () => {
  await as('anon');
  await rawQuery(`select set_config('request.headers', '{"x-forwarded-for":"192.0.2.55"}', false)`);
  const r = await rawQuery(`select public.submit_public_registration('to', $1, $2) r`, [prof(makeCpf(838383838)), '"texto"']);
  assert(r.rows[0].r.error && r.rows[0].r.error.message === 'Requisição inválida.', JSON.stringify(r.rows[0].r));
  await expectError(rawQuery(`select private.submit_public_registration_core('to', $1, $2)`, [prof(makeCpf(838383838)), link()]), 'permission denied');
  await expectError(rawQuery(`select private.client_hash()`), 'permission denied');
});
await test('redefinição de MFA registrada só por administrador; login por qualquer usuário do painel', async () => {
  await as('authenticated', OPER);
  await db.query(`select public.log_event('login', 'Acesso ao painel administrativo')`);
  await expectError(db.query(`select public.log_event('mfa_reset', 'x')`), 'Acesso não autorizado');
  await expectError(db.query(`select public.log_event('delete', 'x')`), 'Evento inválido');
  await as('authenticated', ADMIN);
  await db.query(`select public.log_event('mfa_reset', 'Verificação em duas etapas redefinida')`);
  const r = (await ownerQuery(`select action from public.audit_logs where entity = 'auth' order by id desc limit 1`)).rows[0];
  assert(r.action === 'permission', JSON.stringify(r));
});
await test('retenção das planilhas: só o serviço (service_role) marca a remoção', async () => {
  await as('authenticated', ADMIN);
  await expectError(db.query(`select public.mark_import_files_purged(array[$1]::uuid[])`, [instImport.import_id]), 'permission denied');
  await db.exec('reset role');
  await db.exec('set role service_role');
  const n = (await db.query(`select public.mark_import_files_purged(array[$1]::uuid[]) n`, [instImport.import_id])).rows[0].n;
  assert(n === 1, `marcou ${n}`);
  const h = (await ownerQuery(`select file_path, inconsistencias_path, arquivos_removidos_em from public.import_history where id = $1`, [instImport.import_id])).rows[0];
  assert(h.file_path === null && h.inconsistencias_path === null && h.arquivos_removidos_em, JSON.stringify(h));
  const a = (await ownerQuery(`select count(*)::int n from public.audit_logs where summary like 'Retenção:%'`)).rows[0].n;
  assert(a === 1, 'remoção não registrada no histórico');
  await as('authenticated', ADMIN);
});

await test('migration 600 pode ser reaplicada sobre ela mesma (sem perder dados)', async () => {
  await db.exec('reset role');
  const antes = (await db.query(`select count(*)::int n from public.institutions where dependencia_administrativa is not null`)).rows[0].n;
  await db.exec(readFileSync(join(dir, '20261211000600_instituicoes_dependencia.sql'), 'utf8'));
  const depois = (await db.query(`select count(*)::int n from public.institutions where dependencia_administrativa is not null`)).rows[0].n;
  assert(antes > 0 && antes === depois, `antes ${antes}, depois ${depois}`);
});

console.log(`\n${passed} teste(s) aprovado(s), ${failed} falha(s).`);
await db.close();
process.exit(failed ? 1 : 0);
