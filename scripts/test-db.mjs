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

async function as(role, uid) {
  await db.exec(`reset role;`);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [uid ? JSON.stringify({ sub: uid, role }) : '']);
  await db.exec(`set role ${role};`);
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
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`);

console.log('▶ Aplicando migrations');
const dir = join(root, 'supabase', 'migrations');
for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  try { await db.exec(readFileSync(join(dir, file), 'utf8')); console.log(`  ✔ ${file}`); }
  catch (e) { console.log(`  ✘ ${file}: ${e.message}`); process.exit(1); }
}

await db.exec(`
  insert into auth.users values ('${ADMIN}','admin@teste.local'),('${OPER}','operador@teste.local'),
    ('${OUTSIDER}','outro@teste.local'),('${ADMIN2}','admin2@teste.local');
  insert into public.admin_users (user_id, full_name, email, role) values
    ('${ADMIN}','Administrador Teste','admin@teste.local','admin'),
    ('${OPER}','Operador Teste','operador@teste.local','operador');
`);

const cpf1 = makeCpf(123456789);
const cpf2 = makeCpf(987654321);
const cpf3 = makeCpf(111222333);
const cpf4 = makeCpf(444555666);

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
  const r = await db.query(`select public.submit_public_registration($1, $2) r`, [prof(cpf1), link()]);
  assert(r.rows[0].r.protocolo?.length === 10, 'protocolo ausente');
});
await test('impede CPF duplicado', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf1), link()]), 'CPF já possui cadastro'));
await test('rejeita CPF inválido', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof('12345678900'), link()]), 'CPF inválido'));
await test('rejeita código fora do domínio', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2, { profissional_sexo: 9 }), link()]), 'PROFISSIONAL_SEXO'));
await test('rejeita função inexistente (13)', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2), link({ co_funcao: 13 })]), 'CO_FUNCAO'));
await test('rejeita função desativada (1 - Docente)', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2), link({ co_funcao: 1 })]), 'CO_FUNCAO'));
await test('rejeita fim de vínculo antes do início', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2), link({ data_fim_vinculo_profissional_rede: '2009-01-01' })]), 'DATA_FIM_VINCULO'));
await test('rejeita conclusão antes do início', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2, { ano_conclusao_formacao_academica: 2000 }), link()]), 'ANO_CONCLUSAO'));
await test('rejeita município de outra UF', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2, { profissional_co_municipio_res: 5208707 }), link()]), 'PROFISSIONAL_CO_MUNICIPIO_RES'));
await test('rejeita "Não possui" combinado com deficiência', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2, { profissional_deficiencia: [11, 4] }), link()]), 'PROFISSIONAL_DEFICIENCIA'));
await test('ignora campos de controle enviados pelo cliente', async () => {
  await db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf2, { origem: 'admin', id: ADMIN, created_by: ADMIN }), link()]);
});
await test('vários códigos INEP geram um vínculo cada', async () => {
  const cpf5 = makeCpf(555666777);
  await db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf5), [link(), link({ co_entidade: '17000002' }), link({ co_entidade: '17000099' })]]);
  await db.exec('reset role');
  const r = await db.query(
    `select array_agg(l.co_entidade order by l.co_entidade) e from public.professional_links l
       join public.professionals p on p.id = l.professional_id where p.profissional_cpf = $1`, [cpf5]);
  await as('anon');
  assert(JSON.stringify(r.rows[0].e) === JSON.stringify(['17000001', '17000002', '17000099']), `vínculos: ${JSON.stringify(r.rows[0].e)}`);
});
await test('rejeita códigos INEP repetidos', () => expectError(
  db.query(`select public.submit_public_registration($1, $2)`, [prof(makeCpf(666777888)), [link(), link()]]), 'repetidos'));
await test('formulário desativado bloqueia envio', async () => {
  await db.exec('reset role');
  await db.exec(`update public.system_settings set value = 'false' where key = 'public_form_enabled'`);
  await as('anon');
  await expectError(db.query(`select public.submit_public_registration($1, $2)`, [prof(cpf3), link()]), 'indisponível');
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
await test('não lê histórico', async () => {
  const r = await db.query(`select count(*)::int n from public.audit_logs`);
  assert(r.rows[0].n === 0, 'vazamento do histórico');
});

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
  assert(e.rows[0].e.length === 1 && e.rows[0].e[0].PROFISSIONAL_CPF === cpf1, 'busca por protocolo');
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
  const a = await db.query(`select count(*)::int n from public.audit_logs where action = 'export'`);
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
await test('histórico mascara CPF', async () => {
  const r = await db.query(`select new_data->>'profissional_cpf' c from public.audit_logs where entity = 'professionals' and action = 'create' limit 1`);
  assert(r.rows[0].c.startsWith('***.'), 'CPF em claro no histórico');
});
await test('histórico é imutável', () => expectError(db.query(`delete from public.audit_logs`), 'permission denied'));

console.log('▶ Administrador');
await as('authenticated', ADMIN);
await test('não altera o próprio perfil', () => expectError(
  db.query(`update public.admin_users set role = 'operador' where user_id = $1`, [ADMIN]), 'próprio perfil'));
await test('altera tabela auxiliar (com auditoria)', async () => {
  await db.query(`insert into public.lookup_tables (domain, code, description) values ('nacionalidade', 620, 'Portugal')`);
  const r = await db.query(`select count(*)::int n from public.audit_logs where action = 'settings'`);
  assert(r.rows[0].n >= 1, 'alteração não auditada');
});
await test('gerencia permissões (com auditoria)', async () => {
  await db.query(`insert into public.admin_users (user_id, full_name, email, role) values ($1, 'Admin Dois', 'admin2@teste.local', 'admin')`, [ADMIN2]);
  await db.query(`update public.admin_users set role = 'admin' where user_id = $1`, [OPER]);
  await db.query(`update public.admin_users set role = 'operador' where user_id = $1`, [OPER]);
  const r = await db.query(`select count(*)::int n from public.audit_logs where action = 'permission'`);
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

console.log(`\n${passed} teste(s) aprovado(s), ${failed} falha(s).`);
await db.close();
process.exit(failed ? 1 : 0);
