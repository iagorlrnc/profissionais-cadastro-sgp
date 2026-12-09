/**
 * Preenche o arquivo da planilha modelo oficial (modelo-planilha/*.xlsx) com linhas de dados.
 *
 * O arquivo é editado diretamente no XML (em vez de ser recriado por uma biblioteca) para manter
 * intactos cabeçalhos, mesclagens, comentários dos códigos, validações de dados, tabela e estilos.
 * As linhas de dados começam na linha 4 e usam os estilos da primeira linha de dados do modelo.
 */
// Cópia do modelo oficial servida pelo Next.js (public/modelo)
const templateUrl = '/modelo/planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx';
import { FIELDS, type FieldDef } from '@/schemas/fields';

export type TemplateRow = Record<string, string | number | null | undefined>;

const SHEET_PATH = 'xl/worksheets/sheet1.xml';
const FIRST_DATA_ROW = 4;
const NUMERIC_KINDS = new Set(['code', 'uf', 'municipio', 'year', 'number', 'inep']);

let cached: Promise<ArrayBuffer> | null = null;

/** Baixa (uma vez) o arquivo modelo empacotado com a aplicação */
export function loadOfficialTemplate(): Promise<ArrayBuffer> {
  cached ??= fetch(templateUrl).then((r) => {
    if (!r.ok) throw new Error('Não foi possível carregar a planilha modelo oficial.');
    return r.arrayBuffer();
  });
  cached.catch(() => (cached = null));
  return cached;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // remove caracteres de controle inválidos em XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Número de série de data do Excel (sistema 1900) a partir de AAAA-MM-DD ou DD/MM/AAAA */
export function excelDateSerial(v: string): number | null {
  const s = v.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return Math.round((t - Date.UTC(1899, 11, 30)) / 86_400_000);
}

function cellXml(ref: string, style: string | undefined, d: FieldDef, raw: unknown): string {
  const s = style ? ` s="${style}"` : '';
  if (raw === null || raw === undefined || String(raw).trim() === '') return `<c r="${ref}"${s}/>`;
  if (d.kind === 'date') {
    const serial = excelDateSerial(String(raw));
    if (serial !== null) return `<c r="${ref}"${s}><v>${serial}</v></c>`;
  } else if (NUMERIC_KINDS.has(d.kind)) {
    const n = Number(raw);
    if (Number.isFinite(n) && String(raw).trim() !== '') return `<c r="${ref}"${s}><v>${n}</v></c>`;
  }
  // Texto (CPF, telefone, CEP, matrícula…): mantém zeros à esquerda
  const text = Array.isArray(raw) ? raw.join(';') : String(raw);
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

const ROW_RE = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
const rowNumber = (rowXml: string) => Number(/\br="(\d+)"/.exec(rowXml)?.[1] ?? 0);

/** Estilo (atributo s) de cada coluna em uma linha do modelo */
function rowStyles(rowXml: string | undefined): Map<string, string> {
  const styles = new Map<string, string>();
  if (!rowXml) return styles;
  for (const m of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>)/g)) {
    const col = /\br="([A-Z]+)\d+"/.exec(m[1])?.[1];
    const s = /\bs="(\d+)"/.exec(m[1])?.[1];
    if (col && s) styles.set(col, s);
  }
  return styles;
}

/** Gera o XML da planilha com as linhas de dados a partir da linha 4 */
export function fillSheetXml(xml: string, rows: TemplateRow[]): string {
  const start = xml.indexOf('<sheetData>');
  const end = xml.indexOf('</sheetData>');
  if (start < 0 || end < 0) throw new Error('Planilha modelo em formato inesperado.');
  const body = xml.slice(start + '<sheetData>'.length, end);

  const existing = new Map<number, string>();
  for (const m of body.matchAll(ROW_RE)) existing.set(rowNumber(m[0]), m[0]);
  const styles = rowStyles(existing.get(FIRST_DATA_ROW));
  const lastData = FIRST_DATA_ROW + rows.length - 1;

  const generated = new Map<number, string>();
  rows.forEach((row, i) => {
    const r = FIRST_DATA_ROW + i;
    const cells = FIELDS.map((d) => cellXml(`${d.letter}${r}`, styles.get(d.letter), d, row[d.key])).join('');
    generated.set(r, `<row r="${r}">${cells}</row>`);
  });

  const numbers = [...new Set([...existing.keys(), ...generated.keys()])].sort((a, b) => a - b);
  const out = numbers.map((n) => (n >= FIRST_DATA_ROW && n <= lastData ? generated.get(n)! : existing.get(n)!)).join('');
  return xml.slice(0, start) + '<sheetData>' + out + xml.slice(end);
}

/** Amplia a tabela do modelo se houver mais linhas do que ela cobre */
function growTableRef(xml: string, lastRow: number): string {
  return xml.replace(/(<table\b[^>]*?\bref=")([A-Z]+)(\d+):([A-Z]+)(\d+)(")/, (all, pre, c1, r1, c2, r2, post) =>
    Number(r2) >= lastRow ? all : `${pre}${c1}${r1}:${c2}${lastRow}${post}`,
  );
}

/** Retorna o arquivo .xlsx do modelo oficial preenchido com as linhas informadas */
export async function fillOfficialTemplate(rows: TemplateRow[], template?: ArrayBuffer): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(template ?? (await loadOfficialTemplate()));
  const sheet = zip.file(SHEET_PATH);
  if (!sheet) throw new Error('Planilha modelo em formato inesperado.');
  zip.file(SHEET_PATH, fillSheetXml(await sheet.async('string'), rows), { createFolders: false });

  const lastRow = FIRST_DATA_ROW + rows.length - 1;
  for (const path of Object.keys(zip.files).filter((p) => /^xl\/tables\/[^/]+\.xml$/.test(p))) {
    zip.file(path, growTableRef(await zip.file(path)!.async('string'), lastRow), { createFolders: false });
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
