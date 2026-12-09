// Gera o SQL de carga de profissionais (e vínculos) a partir de uma planilha da rede no modelo oficial.
//
// Uso:
//   node scripts/gerar-sql-carga.mjs <planilha.xlsx> [pasta-saida]
//        [--admin-email=email] [--lote=1000] [--remover-cpfs-de=<planilha-carga-anterior.xlsx>]
//
// O que faz:
//   1. Lê a planilha (linha de cabeçalho com os identificadores técnicos, ex.: PROFISSIONAL_CPF).
//      Aceita o modelo completo (39 colunas, A–AM) ou só parte dele; colunas fora do modelo são ignoradas.
//   2. Padroniza os valores para as tabelas atuais e agrupa as linhas por CPF (um profissional, N vínculos).
//   3. Valida tudo no PostgreSQL com as migrations reais do projeto (PGlite) e a base de municípios do IBGE,
//      para que o SQL gerado rode sem erros no Supabase.
//   4. Gera o SQL (completo e em partes) e um relatório CSV com ajustes e recusas por linha.
//
// Com --remover-cpfs-de, o SQL também remove os profissionais carregados anteriormente (origem
// "importacao") cujos CPFs estão na planilha indicada — uma única vez, antes da nova carga.
//
// Os arquivos gerados contêm dados pessoais: ficam na pasta de saída, que não deve ir para o Git.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import ExcelJS from 'exceljs';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;

const input = positional[0];
if (!input) {
  console.error('Uso: node scripts/gerar-sql-carga.mjs <planilha.xlsx> [pasta-saida] [--admin-email=email] [--lote=1000] [--remover-cpfs-de=planilha-anterior.xlsx]');
  process.exit(1);
}
const outDir = resolve(positional[1] ?? join(root, 'carga-dados'));
const adminEmail = option('admin-email', '');
const batchSize = Math.max(100, Number(option('lote', 1000)) || 1000);
const removeFrom = option('remover-cpfs-de', '');
// Rede de ensino de destino (sigla da UF = subdomínio do formulário)
const rede = option('rede', 'to').toLowerCase();
if (!/^[a-z]{2}$/.test(rede)) { console.error('--rede deve ser a sigla da UF (ex.: to, ma, sp).'); process.exit(1); }
const fileName = basename(input);

// ------------------------------------------------------------------ modelo oficial
const PROF = [
  ['PROFISSIONAL_CPF', 'cpf'], ['PROFISSIONAL_NOME', 'nome'], ['PROFISSIONAL_NOME_SOCIAL', 'nome_social'],
  ['PROFISSIONAL_DT_NASCIMENTO', 'date'], ['PROFISSIONAL_SEXO', 'code_req'], ['PROFISSIONAL_GENERO', 'code'],
  ['PROFISSIONAL_RACA_COR', 'code_req'], ['PROFISSIONAL_QUILOMBOLA', 'code_req'], ['PROFISSIONAL_NACIONALIDADE', 'code_req'],
  ['PROFISSIONAL_TELEFONE', 'phone'], ['PROFISSIONAL_E_MAIL', 'email'], ['CO_NIVEL_ESCOLARIDADE', 'code_req'],
  ['CO_TIPO_ENSINO_MEDIO', 'code'], ['NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL', 'code'],
  ['PROFISSIONAL_CO_UF_RES', 'int'], ['PROFISSIONAL_CO_MUNICIPIO_RES', 'int'], ['PROFISSIONAL_DS_LOGRADOURO_RES', 'text'],
  ['PROFISSIONAL_NU_ENDERECO_RES', 'house'], ['PROFISSIONAL_BAIRRO_RES', 'text'], ['PROFISSIONAL_CEP_RES', 'cep'],
  ['PROFISSIONAL_LOCALIZACAO_GEOGRAFICA', 'code'], ['PROFISSIONAL_LOCALIZACAO_DIFERENCIADA', 'code'],
  ['PROFISSIONAL_DEFICIENCIA', 'multicode'], ['CO_TIPO_FORMACAO_ACADEMICA', 'code_req'],
  ['CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', 'code_req'], ['NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA', 'institution'],
  ['NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL', 'code'], ['ANO_INICIO_FORMACAO_ACADEMICA', 'year'],
  ['ANO_CONCLUSAO_FORMACAO_ACADEMICA', 'year'],
];
const LINK = [
  ['CO_ENTIDADE', 'inep'], ['CO_TIPO_VINCULO', 'code_req'], ['SITUACAO_VINCULO_PROFISSIONAL_REDE', 'code_req'],
  ['DATA_INICIO_VINCULO_PROFISSIONAL_REDE', 'date'], ['DATA_FIM_VINCULO_PROFISSIONAL_REDE', 'date'],
  ['CO_FUNCAO', 'code_req'], ['DATA_INGRESSO', 'date'], ['DATA_FIM', 'date'], ['CARGA_HORARIA_SEMANAL', 'hours'],
  ['PROFISSIONAL_IDENTIFICACAO_INSTITUICAO', 'matricula'],
];
const PROF_COLS = PROF.map(([k]) => k.toLowerCase());
const LINK_COLS = LINK.map(([k]) => k.toLowerCase());
// Códigos obrigatórios com valor oficial "Não informado" (0): vazio recebe 0
const ZERO_DEFAULT = new Set(['PROFISSIONAL_SEXO', 'PROFISSIONAL_RACA_COR', 'PROFISSIONAL_QUILOMBOLA', 'PROFISSIONAL_NACIONALIDADE',
  'CO_NIVEL_ESCOLARIDADE', 'CO_TIPO_FORMACAO_ACADEMICA', 'CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA', 'CO_TIPO_VINCULO']);
const PROF_TYPES = Object.fromEntries(PROF.map(([k, t]) => [k.toLowerCase(), t]));
const LINK_TYPES = Object.fromEntries(LINK.map(([k, t]) => [k.toLowerCase(), t]));

// ------------------------------------------------------------------ normalização
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const clean = (v) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
};
const ALPHA_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' .-]*$/;
const INSTITUTION_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' .()&/-]*$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const thisYear = new Date().getFullYear();

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return v.text;
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    return null;
  }
  return v;
}

function isValidCpf(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (len) => {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(cpf[i]) * (len + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}

function parseDate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  let y, mo, d;
  if (m) [d, mo, y] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) [y, mo, d] = [m[1], m[2], m[3]];
  else return null;
  const t = new Date(Date.UTC(+y, +mo - 1, +d));
  if (t.getUTCFullYear() !== +y || t.getUTCMonth() !== +mo - 1 || t.getUTCDate() !== +d) return null;
  return `${y}-${mo}-${d}`;
}

/** Normaliza um campo; devolve o valor e registra ajustes ou recusas */
function normField(key, type, raw, note) {
  const empty = raw === null || raw === undefined || String(raw).trim() === '';
  switch (type) {
    case 'cpf': {
      let cpf = digits(raw);
      if (!cpf) return note.reject('vazio');
      if (cpf.length < 11) { cpf = cpf.padStart(11, '0'); note.adjust('zeros à esquerda restaurados'); }
      if (!isValidCpf(cpf)) return note.reject('CPF inválido (dígitos verificadores)');
      return cpf;
    }
    case 'nome': {
      const v = clean(raw);
      if (!v) return note.reject('vazio');
      if (!ALPHA_RE.test(v)) return note.reject('contém caracteres inválidos (corrigir manualmente)');
      return v;
    }
    case 'nome_social': {
      const v = clean(raw);
      if (v && (!ALPHA_RE.test(v) || v.length > 150)) { note.adjust('valor inválido descartado'); return null; }
      return v;
    }
    case 'text':
      return clean(raw);
    case 'date': {
      if (empty) return null;
      const d = parseDate(cellValue(raw));
      if (!d) note.adjust('data inválida descartada');
      return d;
    }
    case 'code':
    case 'code_req': {
      if (empty) {
        if (type === 'code_req' && ZERO_DEFAULT.has(key)) { note.adjust('vazio, preenchido com 0 (Não informado)'); return 0; }
        return null;
      }
      const n = digits(raw);
      if (!n) { note.adjust('valor não numérico descartado'); return null; }
      return Number(n);
    }
    case 'int':
      return digits(raw) ? Number(digits(raw)) : null;
    case 'phone': {
      const t = digits(raw);
      if (t && (t.length < 10 || t.length > 12)) { note.adjust(`valor com ${t.length} dígito(s) descartado`); return null; }
      return t || null;
    }
    case 'email': {
      const e = clean(raw)?.toLowerCase() ?? null;
      if (e && (!EMAIL_RE.test(e) || e.length > 254)) { note.adjust('e-mail inválido descartado'); return null; }
      return e;
    }
    case 'cep': {
      const c = digits(raw);
      if (c && c.length !== 8) { note.adjust(`CEP com ${c.length} dígito(s) descartado`); return null; }
      return c || null;
    }
    case 'house': {
      const v = clean(raw);
      if (!v) return null;
      const n = v.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^0-9A-Z]/g, '');
      if (n.length < 1 || n.length > 6) { note.adjust('fora do padrão (até 6 caracteres alfanuméricos) descartado'); return null; }
      if (n !== v.toUpperCase()) note.adjust('espaços/símbolos removidos');
      return n;
    }
    case 'multicode': {
      const list = [...new Set(String(cellValue(raw) ?? '').split(/[;,]/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number))].sort((a, b) => a - b);
      if (list.length === 0) { note.adjust('vazio, preenchido com 0 (Não informado)'); return [0]; }
      if (list.length > 1 && (list.includes(0) || list.includes(11))) {
        const specific = list.filter((c) => c !== 0 && c !== 11);
        note.adjust('0/11 combinados com outros códigos; mantidos os códigos específicos');
        return specific;
      }
      return list;
    }
    case 'institution': {
      let v = clean(String(raw ?? '').replace(/[,;:]/g, ' '));
      if (v && (!INSTITUTION_RE.test(v) || v.length > 255)) { note.adjust('nome fora do padrão (apenas letras) descartado'); v = null; }
      return v;
    }
    case 'year': {
      if (empty) return null;
      const y = Number(digits(raw));
      if (!/^\d{4}$/.test(digits(raw)) || y < 1900 || y > thisYear + 10) { note.adjust('ano inválido descartado'); return null; }
      return y;
    }
    case 'inep': {
      const c = digits(raw);
      if (!c) return note.reject('vazio (vínculo não criado)');
      if (c.length !== 8) return note.reject('não tem 8 dígitos (vínculo não criado)');
      return c;
    }
    case 'hours': {
      if (empty) return null;
      const h = Number(digits(raw));
      if (!h || h < 1 || h > 168) { note.adjust('fora de 1 a 168 horas, descartada'); return null; }
      return h;
    }
    case 'matricula': {
      const v = clean(raw);
      if (!v) return null;
      const groups = v.match(/\d+/g) ?? [];
      if (groups.length === 0) { note.adjust('sem números, descartada'); return null; }
      if (groups.length > 1 || /[^\d]/.test(v)) note.adjust(groups.length > 1 ? 'mais de um número; mantido o primeiro' : 'caracteres não numéricos removidos');
      return groups[0].slice(0, 30);
    }
    default:
      return clean(raw);
  }
}

function normalizeRow(get, present) {
  const prof = {};
  const link = {};
  const ajustes = [];
  const recusas = [];
  const linkRecusas = [];
  for (const [key, type] of PROF) {
    const col = key.toLowerCase();
    if (!present.has(key)) {
      // Coluna ausente na planilha: obrigatórias com "Não informado" recebem 0
      if (type === 'code_req' && ZERO_DEFAULT.has(key)) prof[col] = 0;
      else if (type === 'multicode') prof[col] = [0];
      else prof[col] = null;
      continue;
    }
    const note = { adjust: (m) => ajustes.push(`${key}: ${m}`), reject: (m) => { recusas.push(`${key}: ${m}`); return null; } };
    prof[col] = normField(key, type, cellValue(get(key)), note);
  }
  // Coerência da formação (o banco recusaria o cadastro inteiro)
  if (prof.ano_inicio_formacao_academica && prof.profissional_dt_nascimento
      && prof.ano_inicio_formacao_academica < Number(prof.profissional_dt_nascimento.slice(0, 4))) {
    ajustes.push('ANO_INICIO_FORMACAO_ACADEMICA: anterior ao nascimento, descartado');
    prof.ano_inicio_formacao_academica = null;
  }
  if (prof.ano_inicio_formacao_academica && prof.ano_inicio_formacao_academica > thisYear) {
    ajustes.push('ANO_INICIO_FORMACAO_ACADEMICA: ano futuro descartado');
    prof.ano_inicio_formacao_academica = null;
  }
  if (prof.ano_inicio_formacao_academica && prof.ano_conclusao_formacao_academica
      && prof.ano_conclusao_formacao_academica < prof.ano_inicio_formacao_academica) {
    ajustes.push('ANO_CONCLUSAO_FORMACAO_ACADEMICA: anterior ao ano de início, descartado');
    prof.ano_conclusao_formacao_academica = null;
  }
  if (!prof.profissional_dt_nascimento && present.has('PROFISSIONAL_DT_NASCIMENTO')) recusas.push('PROFISSIONAL_DT_NASCIMENTO: data ausente ou inválida');
  prof.origem = 'importacao';

  let hasLink = present.has('CO_ENTIDADE');
  if (hasLink) {
    for (const [key, type] of LINK) {
      const col = key.toLowerCase();
      const note = { adjust: (m) => ajustes.push(`${key}: ${m}`), reject: (m) => { linkRecusas.push(`${key}: ${m}`); return null; } };
      link[col] = present.has(key) ? normField(key, type, cellValue(get(key)), note) : null;
    }
    if (link.data_fim_vinculo_profissional_rede && link.data_inicio_vinculo_profissional_rede
        && link.data_fim_vinculo_profissional_rede < link.data_inicio_vinculo_profissional_rede) {
      ajustes.push('DATA_FIM_VINCULO_PROFISSIONAL_REDE: anterior ao início do vínculo, descartada');
      link.data_fim_vinculo_profissional_rede = null;
    }
    if (link.data_fim && link.data_ingresso && link.data_fim < link.data_ingresso) {
      ajustes.push('DATA_FIM: anterior ao ingresso na função, descartada');
      link.data_fim = null;
    }
    if (linkRecusas.length) hasLink = false;
  }
  return { prof, link: hasLink ? link : null, ajustes, recusas, linkRecusas };
}

// ------------------------------------------------------------------ SQL
const sqlText = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
function sqlValue(type, v) {
  if (type === 'multicode') return v === null || v === undefined ? 'null::int[]' : `'{${v.join(',')}}'::int[]`;
  if (type === 'date') return v ? `date ${sqlText(v)}` : 'null::date';
  if (['code', 'code_req', 'int', 'year', 'hours'].includes(type)) return v === null || v === undefined ? 'null::int' : String(v);
  return v === null || v === undefined ? 'null::text' : sqlText(v);
}
const profSql = (p, net = 'v_rede') => `(${PROF_COLS.map((c) => sqlValue(PROF_TYPES[c], p[c])).join(', ')}, 'importacao', ${net})`;
const linkSql = (cpf, l) => `(${sqlText(cpf)}, ${LINK_COLS.map((c) => sqlValue(LINK_TYPES[c], l[c])).join(', ')})`;

// ------------------------------------------------------------------ leitura
async function readSheet(path) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const ws = wb.worksheets[0];
  let headerRow = 0;
  const colIndex = {};
  for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) {
    const vals = ws.getRow(r).values.map((v) => String(cellValue(v) ?? '').trim().toUpperCase());
    if (vals.includes('PROFISSIONAL_CPF')) {
      headerRow = r;
      vals.forEach((v, i) => { if (v) colIndex[v] = i; });
      break;
    }
  }
  if (!headerRow) throw new Error(`${basename(path)}: linha de cabeçalho com PROFISSIONAL_CPF não encontrada.`);
  return { ws, headerRow, colIndex };
}

console.log(`▶ Lendo ${input}`);
const { ws, headerRow, colIndex } = await readSheet(input);
const present = new Set(Object.keys(colIndex));
const known = new Set([...PROF, ...LINK].map(([k]) => k));
const ignored = [...present].filter((c) => !known.has(c));
const missingCols = [...known].filter((c) => !present.has(c));
const firstDataRow = headerRow + 2; // linha seguinte à das descrições

const rows = [];
for (let r = firstDataRow; r <= ws.rowCount; r++) {
  const vals = ws.getRow(r).values;
  if (!vals || vals.length === 0) continue;
  const get = (col) => (col in colIndex ? vals[colIndex[col]] : null);
  if ([...known].every((c) => { const v = cellValue(get(c)); return v === null || v === ''; })) continue;
  rows.push({ linha: r, idSgp: 'ID_SGP_PROFISSIONAL' in colIndex ? cellValue(vals[colIndex.ID_SGP_PROFISSIONAL]) : null, ...normalizeRow(get, present) });
}
console.log(`  ${rows.length} linha(s); colunas fora do modelo ignoradas: ${ignored.join(', ') || 'nenhuma'}`);
if (missingCols.length) console.log(`  colunas do modelo ausentes: ${missingCols.join(', ')}`);

// Agrupa por CPF: primeira linha define os dados pessoais; demais linhas acrescentam vínculos
const people = new Map();
for (const row of rows) {
  if (row.recusas.length) continue;
  const cpf = row.prof.profissional_cpf;
  const person = people.get(cpf);
  if (!person) people.set(cpf, { cpf, first: row, rows: [row], links: row.link ? [{ row, link: row.link }] : [] });
  else {
    person.rows.push(row);
    const diverge = PROF_COLS.filter((c) => JSON.stringify(person.first.prof[c]) !== JSON.stringify(row.prof[c]));
    if (diverge.length) row.ajustes.push(`dados pessoais diferentes da linha ${person.first.linha} (${diverge.join(', ')}); mantidos os da primeira linha`);
    if (row.link) person.links.push({ row, link: row.link });
  }
}

// CPFs da carga anterior a remover
let removeCpfs = [];
if (removeFrom) {
  const old = await readSheet(removeFrom);
  const idx = old.colIndex.PROFISSIONAL_CPF;
  for (let r = old.headerRow + 2; r <= old.ws.rowCount; r++) {
    const d = digits(cellValue(old.ws.getRow(r).values?.[idx]));
    if (d) removeCpfs.push(d.padStart(11, '0'));
  }
  removeCpfs = [...new Set(removeCpfs)].filter(isValidCpf).sort();
  console.log(`  ${removeCpfs.length} CPF(s) da carga anterior (${basename(removeFrom)}) serão removidos`);
}

// ------------------------------------------------------------------ validação no banco
console.log('▶ Validando no PostgreSQL com as migrations do projeto');
const db = new PGlite({ extensions: { pg_trgm, pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema extensions;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
`);
const migDir = join(root, 'supabase', 'migrations');
for (const f of readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(readFileSync(join(migDir, f), 'utf8'));
await db.query(`insert into public.networks (uf_code, sigla, nome) select u.code, lower(u.sigla), 'Rede ' || u.nome from public.ibge_ufs u where lower(u.sigla) = $1 on conflict do nothing`, [rede]);

const ufs = [...new Set([...people.values()].map((p) => p.first.prof.profissional_co_uf_res).filter(Boolean))];
let ibgeOk = true;
for (const uf of ufs) {
  try {
    const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`);
    if (!res.ok) throw new Error(String(res.status));
    const list = await res.json();
    const values = list.map((m) => `(${Number(m.id)}, ${sqlText(m.nome)}, ${uf})`).join(',');
    if (values) await db.exec(`insert into public.ibge_municipios (code, nome, uf_code) values ${values} on conflict do nothing`);
  } catch (e) {
    ibgeOk = false;
    console.warn(`  ! Municípios da UF ${uf} indisponíveis no IBGE (${e.message}); validado só o formato.`);
  }
}

// Funções usadas na planilha que estão desativadas no formulário: a carga as reativa só durante a execução
const funcoes = [...new Set([...people.values()].flatMap((p) => p.links.map((l) => l.link.co_funcao)).filter((c) => c !== null))].sort((a, b) => a - b);
const inativas = (await db.query(`select array_agg(code order by code) c from public.lookup_tables where domain = 'funcao' and not active and code = any($1::int[])`, [funcoes])).rows[0].c ?? [];
await db.query(`update public.lookup_tables set active = true where domain = 'funcao' and code = any($1::int[])`, [inativas]);

const errDetail = (e) => {
  try { return Object.entries(JSON.parse(e.detail)).map(([k, v]) => `${k}: ${v}`).join(' | '); } catch { return e.message; }
};
const accepted = [];
await db.exec('begin');
for (const person of people.values()) {
  try {
    await db.exec('savepoint p');
    const id = (await db.query(`insert into public.professionals (${PROF_COLS.join(', ')}, origem, network_id) values ${profSql(person.first.prof, `(select id from public.networks where sigla = '${rede}')`)} returning id`)).rows[0].id;
    await db.exec('release savepoint p');
    const okLinks = [];
    for (const l of person.links) {
      try {
        await db.exec('savepoint l');
        await db.query(`insert into public.professional_links (professional_id, ${LINK_COLS.join(', ')})
          select $1::uuid, ${LINK_COLS.map((c) => `v.${c}`).join(', ')} from (values ${linkSql(person.cpf, l.link)}) as v(cpf, ${LINK_COLS.join(', ')})`, [id]);
        await db.exec('release savepoint l');
        okLinks.push(l);
      } catch (e) {
        await db.exec('rollback to savepoint l');
        l.row.linkRecusas.push(errDetail(e));
      }
    }
    person.okLinks = okLinks;
    accepted.push(person);
  } catch (e) {
    await db.exec('rollback to savepoint p');
    for (const r of person.rows) r.recusas.push(errDetail(e));
  }
}
await db.exec('commit');

// ------------------------------------------------------------------ saída
rmSync(join(outDir, 'partes'), { recursive: true, force: true });
mkdirSync(join(outDir, 'partes'), { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
const totalLinks = accepted.reduce((n, p) => n + p.okLinks.length, 0);
const historyName = (part) => `${fileName}${part ? ` (${part})` : ''} - carga SQL`;

const header = (title, people, links, withRemoval) => `-- =============================================================================
-- ${title}
-- Origem: ${fileName}
-- Gerado em: ${stamp} UTC por scripts/gerar-sql-carga.mjs
-- Neste arquivo: ${people} profissional(is) e ${links} vínculo(s)
${withRemoval ? `-- Remove antes a carga anterior: ${removeCpfs.length} CPF(s) de ${basename(removeFrom)} (origem "importacao"),
--   apenas na primeira execução (enquanto esta carga não constar no histórico de importações).
` : ''}--
-- ATENÇÃO: contém dados pessoais (LGPD). Não versionar nem compartilhar.
--
-- Padronização aplicada (modelo oficial de 39 colunas):
--   * CPF com zeros à esquerda restaurados; datas DD/MM/AAAA convertidas; telefone/CEP/e-mail/número/ano
--     fora do padrão descartados (campos opcionais); códigos obrigatórios vazios = 0 (Não informado).
--   * Cada linha da planilha gera um vínculo; linhas sem código INEP válido não geram vínculo.
${inativas.length ? `--   * Funções desativadas no formulário e presentes na planilha (${inativas.join(', ')}) são reativadas apenas
--     durante a carga e desativadas novamente ao final.
` : ''}--   * Colunas ignoradas por não pertencerem ao modelo: ${ignored.join(', ') || 'nenhuma'}.
--   * CPF já cadastrado por outra origem é ignorado; o script pode ser executado mais de uma vez.
--
-- Como executar: Supabase → SQL Editor → colar o conteúdo e clicar em Run (tudo ou nada).
-- =============================================================================
`;

const claimsSql = `  perform set_config('request.jwt.claims', coalesce((select json_build_object('sub', au.user_id, 'role', 'authenticated')::text from public.admin_users au where lower(au.email) = lower(${sqlText(adminEmail)}) and au.active), ''), true);`;
const guardSql = `not exists (select 1 from public.import_history h where h.file_name like ${sqlText(`${fileName}%carga SQL`)} and h.inserted > 0)`;

const removalSql = () => {
  if (!removeCpfs.length) return [];
  const out = [];
  out.push('  -- 1. Remove a carga anterior (somente na primeira execução desta nova carga)');
  out.push(`  if ${guardSql} then`);
  out.push('    delete from public.professionals p');
  out.push("     where p.origem = 'importacao' and p.network_id = v_rede");
  out.push('       and p.profissional_cpf = any (array[');
  for (let i = 0; i < removeCpfs.length; i += 12) out.push(`         ${removeCpfs.slice(i, i + 12).map(sqlText).join(', ')}${i + 12 < removeCpfs.length ? ',' : ''}`);
  out.push('       ]);');
  out.push('    get diagnostics v_removidos = row_count;');
  out.push('  end if;');
  out.push('');
  return out;
};

const block = (list, part, withRemoval) => {
  const nLinks = list.reduce((n, p) => n + p.okLinks.length, 0);
  const out = [];
  out.push('do $carga$');
  out.push('declare');
  out.push('  v_antes int;');
  out.push('  v_inseridos int;');
  out.push('  v_vinculos int := 0;');
  out.push('  v_removidos int := 0;');
  out.push('  v_funcoes int[];');
  out.push('  v_rede uuid;');
  out.push('begin');
  out.push('  -- Autor das alterações no histórico (administrador do painel)');
  out.push(claimsSql);
  out.push(`  select n.id into v_rede from public.networks n where n.sigla = ${sqlText(rede)};`);
  out.push(`  if v_rede is null then raise exception 'Rede "${rede}" não cadastrada. Cadastre-a no painel do superadmin antes da carga.'; end if;`);
  out.push('');
  if (withRemoval) out.push(...removalSql());
  if (list.length) {
    if (inativas.length) {
      out.push('  -- 2. Reativa temporariamente as funções da planilha que estão desativadas no formulário');
      out.push(`  select coalesce(array_agg(code), '{}') into v_funcoes from public.lookup_tables where domain = 'funcao' and not active and code = any ('{${inativas.join(',')}}'::int[]);`);
      out.push("  update public.lookup_tables set active = true where domain = 'funcao' and code = any (v_funcoes);");
      out.push('');
    }
    out.push('  -- 3. Profissionais');
    out.push('  select count(*) into v_antes from public.professionals;');
    for (let i = 0; i < list.length; i += 500) {
      out.push(`  insert into public.professionals (${PROF_COLS.join(', ')}, origem, network_id) values`);
      out.push(list.slice(i, i + 500).map((p) => `    ${profSql(p.first.prof)}`).join(',\n'));
      out.push('  on conflict (network_id, profissional_cpf) do nothing;');
    }
    out.push('  select count(*) - v_antes into v_inseridos from public.professionals;');
    out.push('');
    const links = list.flatMap((p) => p.okLinks.map((l) => linkSql(p.cpf, l.link)));
    if (links.length) {
      out.push('  -- 4. Vínculos (apenas dos profissionais incluídos nesta execução)');
      for (let i = 0; i < links.length; i += 500) {
        out.push(`  insert into public.professional_links (professional_id, ${LINK_COLS.join(', ')})`);
        out.push(`  select p.id, ${LINK_COLS.map((c) => `v.${c}`).join(', ')}`);
        out.push('  from (values');
        out.push(links.slice(i, i + 500).map((s) => `    ${s}`).join(',\n'));
        out.push(`  ) as v(cpf, ${LINK_COLS.join(', ')})`);
        out.push("  join public.professionals p on p.profissional_cpf = v.cpf and p.network_id = v_rede and p.origem = 'importacao' and p.created_at = now()");
        out.push('  on conflict on constraint professional_links_unique do nothing;');
      }
      out.push('  select count(*) into v_vinculos from public.professional_links l where l.created_at = now();');
      out.push('');
    }
    if (inativas.length) {
      out.push('  -- 5. Desativa novamente as funções reativadas');
      out.push("  update public.lookup_tables set active = false where domain = 'funcao' and code = any (v_funcoes);");
      out.push('');
    }
    out.push('  -- 6. Registro no histórico de importações');
    out.push(`  insert into public.import_history (user_id, user_email, file_name, mode, total_rows, inserted, links_created, skipped, failed, status, errors)
  values (auth.uid(), (select au.email from public.admin_users au where au.user_id = auth.uid()),
          ${sqlText(historyName(part))}, 'skip', ${list.length}, v_inseridos, v_vinculos, ${list.length} - v_inseridos, 0, 'concluida',
          jsonb_build_array(jsonb_build_object('carga_anterior_removida', v_removidos)));`);
    out.push('');
  }
  out.push(`  raise notice 'Carga: % profissional(is) removido(s) da carga anterior, % incluído(s), % vínculo(s).', v_removidos, ${list.length ? 'v_inseridos' : '0'}, v_vinculos;`);
  out.push('end');
  out.push('$carga$;');
  out.push('');
  out.push(`-- Conferência:`);
  out.push(`--   select count(*) from public.professionals where origem = 'importacao';`);
  out.push(`--   select count(*) from public.professional_links l join public.professionals p on p.id = l.professional_id where p.origem = 'importacao';`);
  return out.join('\n');
};

writeFileSync(join(outDir, 'carga-profissionais.sql'),
  header('Carga de profissionais da educação (arquivo completo)', accepted.length, totalLinks, !!removeCpfs.length) + '\n' + block(accepted, '', true), 'utf8');
const parts = Math.ceil(accepted.length / batchSize);
for (let p = 0; p < parts; p++) {
  const list = accepted.slice(p * batchSize, (p + 1) * batchSize);
  const label = `parte ${p + 1} de ${parts}`;
  const nl = list.reduce((n, x) => n + x.okLinks.length, 0);
  // A remoção da carga anterior vai na primeira parte
  writeFileSync(join(outDir, 'partes', `carga-profissionais-parte-${String(p + 1).padStart(2, '0')}.sql`),
    header(`Carga de profissionais da educação (${label})`, list.length, nl, p === 0 && !!removeCpfs.length) + '\n' + block(list, label, p === 0), 'utf8');
}

// Relatório: linha da planilha e ID do SGP, sem repetir nome/CPF
const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const report = ['linha_planilha;id_sgp_profissional;resultado;detalhe'];
for (const r of rows) {
  if (r.recusas.length) report.push([r.linha, r.idSgp, 'PROFISSIONAL RECUSADO', [...r.recusas, ...r.ajustes].join(' | ')].map(csv).join(';'));
  else if (r.linkRecusas.length) report.push([r.linha, r.idSgp, 'INCLUIDO SEM VINCULO', [...r.linkRecusas, ...r.ajustes].join(' | ')].map(csv).join(';'));
  else if (r.ajustes.length) report.push([r.linha, r.idSgp, 'INCLUIDO COM AJUSTES', r.ajustes.join(' | ')].map(csv).join(';'));
}
writeFileSync(join(outDir, 'relatorio-carga.csv'), '﻿' + report.join('\r\n'), 'utf8');

// Resumo
const count = (list) => {
  const c = {};
  for (const m of list) {
    const k = m.replace(/\d+ dígito\(s\)/, 'N dígito(s)').replace(/linha \d+/, 'linha N').replace(/\(([A-Z_, a-z]+)\)/, '(...)');
    c[k] = (c[k] || 0) + 1;
  }
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
};
const rejectedRows = rows.filter((r) => r.recusas.length);
console.log(`\n✔ ${accepted.length} profissional(is) e ${totalLinks} vínculo(s) prontos; ✘ ${rejectedRows.length} linha(s) recusada(s); ${rows.filter((r) => !r.recusas.length && r.linkRecusas.length).length} sem vínculo.`);
console.log(`  Municípios conferidos na base do IBGE: ${ibgeOk ? 'sim' : 'parcialmente'}`);
if (inativas.length) console.log(`  Funções desativadas usadas na planilha (reativadas só durante a carga): ${inativas.join(', ')}`);
console.log('  Ajustes:');
for (const [k, v] of count(rows.filter((r) => !r.recusas.length).flatMap((r) => r.ajustes))) console.log(`    ${String(v).padStart(5)}  ${k}`);
console.log('  Recusas de profissional:');
for (const [k, v] of count(rejectedRows.flatMap((r) => r.recusas))) console.log(`    ${String(v).padStart(5)}  ${k}`);
console.log('  Vínculos não criados:');
for (const [k, v] of count(rows.filter((r) => !r.recusas.length).flatMap((r) => r.linkRecusas))) console.log(`    ${String(v).padStart(5)}  ${k}`);
console.log(`\nArquivos em ${outDir}: carga-profissionais.sql, partes/ (${parts}), relatorio-carga.csv`);
