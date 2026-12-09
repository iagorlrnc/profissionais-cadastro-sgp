import type { CellValue, Workbook } from 'exceljs';
import { loadWorkbook } from './xlsxLoad';
import { FIELDS, FIELD_BY_KEY, LINK_FIELDS, PROFESSIONAL_FIELDS, type FieldDef } from '@/schemas/fields';
import { buildProfessionalSchema, toLinkPayload, toProfessionalPayload } from '@/schemas/professional';
import type { LookupItem } from '@/types';
import { onlyDigits } from './masks';
import { fillOfficialTemplate, loadOfficialTemplate } from './officialTemplate';

export type ExportRow = Record<string, string | number | null>;

const loadExcel = async () => (await import('exceljs')).default;

// ------------------------------------------------------------------ exportação

/** Valor no formato da planilha oficial (datas DD/MM/AAAA, códigos numéricos) */
function exportValue(d: FieldDef, v: unknown): string | number | null {
  if (v === null || v === undefined || v === '') return null;
  if (d.kind === 'date') {
    const s = String(v).slice(0, 10);
    const [y, m, day] = s.split('-');
    return y && m && day ? `${day}/${m}/${y}` : s;
  }
  if (['code', 'uf', 'municipio', 'year', 'number', 'inep'].includes(d.kind)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v);
  }
  return String(v);
}

/** XLSX no arquivo modelo oficial: mesmo cabeçalho (linhas 1–3) e dados a partir da linha 4 */
export async function buildXlsx(rows: ExportRow[], template?: ArrayBuffer): Promise<Blob> {
  return fillOfficialTemplate(rows, template);
}

export function buildCsv(rows: ExportRow[]): Blob {
  const esc = (v: string | number | null) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // Injeção de fórmula (CSV injection): texto iniciado por = + - @ TAB ou CR seria executado
    // pelo Excel/LibreOffice como fórmula. O apóstrofo faz a célula ser lida como texto.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [FIELDS.map((d) => d.key).join(';')];
  for (const r of rows) lines.push(FIELDS.map((d) => esc(exportValue(d, r[d.key]))).join(';'));
  // BOM para abertura correta no Excel (UTF-8)
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

/** O próprio arquivo modelo oficial, sem dados */
export async function buildTemplate(): Promise<Blob> {
  return new Blob([await loadOfficialTemplate()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const timestamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{4})$/, '$1_$2');

// ------------------------------------------------------------------ importação

export interface ParsedRow {
  /** Número da linha na planilha */
  row: number;
  /** Valores no formato do formulário (texto) */
  values: Record<string, string | string[]>;
  errors: { column: string; letter: string; message: string }[];
  cpf: string;
}

export interface ImportGroup {
  cpf: string;
  rows: number[];
  name: string;
  valid: boolean;
  existing: boolean;
  professional: Record<string, unknown>;
  links: { row: number; data: Record<string, unknown> }[];
}

export interface ParseResult {
  sheetName: string;
  headerRow: number;
  missingColumns: string[];
  unknownColumns: string[];
  rows: ParsedRow[];
}

function cellToString(v: CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return cellToString(v.result as CellValue);
    if ('error' in v) return '';
  }
  return String(v).trim();
}

/** Campos cujo valor em branco na planilha equivale ao código 0 (Não informado) */
const BLANK_AS_ZERO = [
  'profissional_sexo', 'profissional_raca_cor', 'profissional_quilombola', 'co_nivel_escolaridade',
  'profissional_deficiencia', 'co_tipo_formacao_academica', 'co_tipo_vinculo',
];

/** Converte o conteúdo da célula para o valor de formulário do campo */
function normalize(d: FieldDef, raw: string): string | string[] {
  const v = raw.trim();
  if (d.kind === 'multicode') {
    return v ? v.split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((x) => String(Number(x))) : [];
  }
  if (!v) return '';
  switch (d.kind) {
    case 'cpf': {
      // A planilha pode ocultar os zeros à esquerda (célula numérica): completa até 11 dígitos.
      // Aceita também o CPF com pontuação (000.000.000-00).
      const digits = /^[\d.\-\s]+$/.test(v) ? v.replace(/\D/g, '') : '';
      return digits && digits.length <= 11 ? digits.padStart(11, '0') : v;
    }
    case 'house':
      // Número da residência: qualquer valor que não seja só números vira 00 (sem número)
      return /^\d+$/.test(v) ? v : '00';
    case 'cep':
      return /^\d+$/.test(v) ? v.padStart(8, '0') : v;
    case 'date': {
      let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
      if (/^\d{4,5}(\.\d+)?$/.test(v)) {
        // Número de série do Excel
        const dt = new Date(Math.round((Number(v) - 25569) * 86400000));
        return dt.toISOString().slice(0, 10);
      }
      return v;
    }
    case 'code':
    case 'uf':
    case 'municipio':
    case 'year':
    case 'number':
      return /^\d+(\.0+)?$/.test(v) ? String(parseInt(v, 10)) : v;
    case 'inep':
    case 'digits':
      return /^\d+(\.0+)?$/.test(v) ? v.replace(/\.0+$/, '') : v;
    default:
      return v;
  }
}

/** Progresso da análise: linhas de dados já validadas e total de linhas da aba */
export type ParseProgress = (done: number, total: number) => void;

/** Devolve o controle ao navegador (para a tela continuar respondendo quando a análise roda fora do worker) */
export const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const YIELD_EVERY = 250;

export async function parseWorkbook(file: File | ArrayBuffer, lookups: LookupItem[], onProgress?: ParseProgress): Promise<ParseResult> {
  const ExcelJS = await loadExcel();
  const wb: Workbook = new ExcelJS.Workbook();
  await loadWorkbook(wb, file);
  const ws = wb.worksheets.find((w) => w.state === 'visible') ?? wb.worksheets[0];
  if (!ws) throw new Error('A planilha não possui abas.');

  // Localiza a linha dos identificadores técnicos
  let headerRow = 0;
  const colMap = new Map<string, number>();
  const unknown: string[] = [];
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const found = new Map<string, number>();
    const extra: string[] = [];
    row.eachCell((cell, col) => {
      const key = cellToString(cell.value).toUpperCase().replace(/\s+/g, '');
      if (FIELD_BY_KEY[key]) found.set(key, col);
      else if (key) extra.push(key);
    });
    if (found.has('PROFISSIONAL_CPF') && found.size >= 10) {
      headerRow = r;
      found.forEach((v, k) => colMap.set(k, v));
      unknown.push(...extra);
      break;
    }
  }
  if (!headerRow) {
    throw new Error('Estrutura não reconhecida: não foi encontrada a linha com os identificadores técnicos (ex.: PROFISSIONAL_CPF). Utilize o modelo oficial.');
  }
  const missing = FIELDS.filter((d) => !colMap.has(d.key)).map((d) => d.key);

  const schema = buildProfessionalSchema(true);
  const lookupSet = new Set(lookups.filter((l) => l.active).map((l) => `${l.domain}:${l.code}`));
  const rows: ParsedRow[] = [];

  const lastRow = ws.rowCount;
  for (let r = headerRow + 1; r <= lastRow; r++) {
    if (onProgress && (r - headerRow) % YIELD_EVERY === 0) {
      onProgress(r - headerRow, lastRow - headerRow);
      await yieldToBrowser();
    }
    const row = ws.getRow(r);
    const raw: Record<string, string> = {};
    for (const d of FIELDS) {
      const col = colMap.get(d.key);
      raw[d.key] = col ? cellToString(row.getCell(col).value) : '';
    }
    if (Object.values(raw).every((v) => !v)) continue;
    // Linha de descrição do modelo oficial
    if (/^Número do CPF/i.test(raw.PROFISSIONAL_CPF) || /^Nome Completo/i.test(raw.PROFISSIONAL_NOME)) continue;

    const values: Record<string, string | string[]> = {};
    for (const d of FIELDS) values[d.column] = normalize(d, raw[d.key]);
    // Em branco equivale a 0 (Não informado/Não informada)
    for (const col of BLANK_AS_ZERO) {
      const v = values[col];
      if (Array.isArray(v) ? v.length === 0 : v === '') values[col] = Array.isArray(v) ? ['0'] : '0';
    }

    const errors: ParsedRow['errors'] = [];
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const col = String(issue.path[0] ?? '');
        const d = FIELDS.find((x) => x.column === col);
        if (d && !errors.some((e) => e.column === d.key)) errors.push({ column: d.key, letter: d.letter, message: issue.message });
      }
    }
    // Códigos devem existir nas tabelas de domínio oficiais
    for (const d of FIELDS) {
      if (!d.domain || errors.some((e) => e.column === d.key)) continue;
      const v = values[d.column];
      const codes = Array.isArray(v) ? v : v ? [v] : [];
      const bad = codes.find((c) => !lookupSet.has(`${d.domain}:${Number(c)}`));
      if (bad !== undefined) errors.push({ column: d.key, letter: d.letter, message: `Código ${bad} não pertence ao domínio oficial.` });
    }
    rows.push({ row: r, values, errors, cpf: onlyDigits(String(values.profissional_cpf)) });
  }

  onProgress?.(lastRow - headerRow, lastRow - headerRow);
  return { sheetName: ws.name, headerRow, missingColumns: missing, unknownColumns: unknown, rows };
}

/** Agrupa as linhas por CPF (um profissional, N vínculos) e verifica divergências */
export function groupRows(rows: ParsedRow[], existingCpfs: Set<string>): ImportGroup[] {
  const groups = new Map<string, { first: ParsedRow; rows: ParsedRow[] }>();
  for (const r of rows) {
    if (!r.cpf || r.errors.some((e) => e.column === 'PROFISSIONAL_CPF')) continue;
    const g = groups.get(r.cpf);
    if (!g) {
      groups.set(r.cpf, { first: r, rows: [r] });
      continue;
    }
    // Dados pessoais devem ser idênticos entre as linhas do mesmo CPF
    const diverging = PROFESSIONAL_FIELDS.filter((d) => JSON.stringify(r.values[d.column]) !== JSON.stringify(g.first.values[d.column]));
    for (const d of diverging) {
      r.errors.push({ column: d.key, letter: d.letter, message: `Diverge da linha ${g.first.row} para o mesmo CPF.` });
    }
    const key = (x: ParsedRow) => LINK_FIELDS.filter((d) => ['co_entidade', 'co_funcao', 'data_ingresso'].includes(d.column)).map((d) => x.values[d.column]).join('|');
    const dup = g.rows.find((x) => key(x) === key(r));
    if (dup) r.errors.push({ column: 'CO_FUNCAO', letter: 'AI', message: `Vínculo duplicado (mesma instituição, função e ingresso da linha ${dup.row}).` });
    g.rows.push(r);
  }

  return [...groups.values()].map(({ first, rows: rs }) => ({
    cpf: first.cpf,
    rows: rs.map((x) => x.row),
    name: String(first.values.profissional_nome ?? ''),
    valid: rs.every((x) => x.errors.length === 0),
    existing: existingCpfs.has(first.cpf),
    professional: toProfessionalPayload(first.values),
    links: rs.map((x) => ({ row: x.row, data: toLinkPayload(x.values) })),
  }));
}
