import type { CellValue } from 'exceljs';
import { loadWorkbook } from './xlsxLoad';
import type { DependenciaAdministrativa } from '@/types';

/**
 * Leitura da planilha "modelo de cadastro de instituição de ensino":
 *   A · Código IBGE do Município (7 dígitos)
 *   B · Código INEP da Instituição de Ensino (8 dígitos)
 *   C · Nome da Instituição de Ensino
 *   D · Dependência Administrativa (0 Não informada; 1 Estadual; 2 Municipal)
 * O cabeçalho fica na linha 3 e os dados começam na linha 4. As colunas são localizadas
 * pelo texto do cabeçalho, então também são aceitas planilhas com os identificadores
 * técnicos (CO_MUNICIPIO, CO_ENTIDADE, NO_ENTIDADE, NO_DEPENDENCIA/TP_DEPENDENCIA).
 */

export const INSTITUTION_TEMPLATE_URL = '/modelo/modelo-cadastro-instituicao-ensino.xlsx';
export const INSTITUTION_TEMPLATE_NAME = 'modelo-cadastro-instituicao-ensino.xlsx';

export type InstitutionColumn = 'co_municipio' | 'co_entidade' | 'nome' | 'dependencia';

export const INSTITUTION_COLUMN_LABEL: Record<InstitutionColumn, string> = {
  co_municipio: 'Código IBGE do Município',
  co_entidade: 'Código INEP da Instituição',
  nome: 'Nome da Instituição de Ensino',
  dependencia: 'Dependência Administrativa',
};

const COLUMNS: InstitutionColumn[] = ['co_municipio', 'co_entidade', 'nome', 'dependencia'];
const HEADER_SCAN = 10;

export interface InstitutionRow {
  row: number;
  co_entidade: string;
  nome: string;
  co_municipio: string;
  /** 'nao_informada' quando a planilha traz 0 (a instituição fica sem dependência) */
  dependencia: DependenciaAdministrativa | 'nao_informada' | null;
  /** Texto original da dependência (para a prévia) */
  dependenciaRaw: string;
  errors: { column: InstitutionColumn; letter: string; message: string }[];
}

export interface InstitutionParseResult {
  sheetName: string;
  headerRow: number;
  missingColumns: string[];
  rows: InstitutionRow[];
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Identifica a coluna pelo texto do cabeçalho */
export function classifyHeader(text: string): InstitutionColumn | null {
  const t = fold(text);
  if (!t) return null;
  if (/inep|co_entidade/.test(t)) return 'co_entidade';
  if (/depend/.test(t)) return 'dependencia';
  if (/munic/.test(t)) return /cod|ibge|co_/.test(t) ? 'co_municipio' : null;
  if (/^nome|^no_entidade|instituic/.test(t)) return 'nome';
  return null;
}

/** 0 → não informada; 1/"Estadual" → estadual; 2/"Municipal" → municipal; vazio e demais valores retornam erro */
export function parseDependencia(raw: string): { value: DependenciaAdministrativa | 'nao_informada' | null; error?: string } {
  const t = fold(raw);
  if (!t) return { value: null, error: 'Campo obrigatório.' };
  const code = t.match(/^(\d+)(?:\.0+)?(?:\s*[-.–:]\s*.*)?$/)?.[1];
  if (code !== undefined) {
    if (code === '1') return { value: 'estadual' };
    if (code === '2') return { value: 'municipal' };
    if (code === '0') return { value: 'nao_informada' };
    return { value: null, error: `Código ${code} não aceito. Use 0 (Não informada), 1 (Estadual) ou 2 (Municipal).` };
  }
  if (t === 'estadual') return { value: 'estadual' };
  if (t === 'municipal') return { value: 'municipal' };
  if (t === 'nao informada' || t === 'nao informado') return { value: 'nao_informada' };
  return { value: null, error: `"${raw.trim()}" não aceito. Use 0 (Não informada), 1 (Estadual) ou 2 (Municipal).` };
}

const digitsOf = (raw: string) => raw.trim().replace(/\.0+$/, '');
const letterOf = (index: number) => {
  let n = index + 1;
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

/**
 * Valida as linhas (matriz de textos, linha 1 = índice 0).
 * ufCode: código IBGE da UF da rede, para conferir o prefixo do município.
 */
export function parseInstitutionRows(matrix: string[][], ufCode?: number | null, sheetName = ''): InstitutionParseResult {
  let headerIndex = -1;
  let lastHeaderIndex = -1;
  let map: Partial<Record<InstitutionColumn, number>> = {};
  for (let i = 0; i < Math.min(HEADER_SCAN, matrix.length); i++) {
    const cells = matrix[i] ?? [];
    // Linha de cabeçalho: só textos (uma linha com códigos numéricos já é de dados)
    if (cells.some((cell) => /^\d+(\.\d+)?$/.test((cell ?? '').trim()))) continue;
    const found: Partial<Record<InstitutionColumn, number>> = {};
    cells.forEach((cell, c) => {
      const col = classifyHeader(cell ?? '');
      if (col && found[col] === undefined) found[col] = c;
    });
    // Exige o INEP e ao menos outra coluna, para que um nome de escola com "INEP" não seja tomado por cabeçalho
    if (found.co_entidade === undefined || Object.keys(found).length < 2) continue;
    lastHeaderIndex = i;
    if (headerIndex < 0 || Object.keys(found).length > Object.keys(map).length) {
      headerIndex = i;
      map = found;
    }
  }
  if (headerIndex < 0) {
    return { sheetName, headerRow: 0, missingColumns: COLUMNS.map((c) => INSTITUTION_COLUMN_LABEL[c]), rows: [] };
  }
  const missing = COLUMNS.filter((c) => map[c] === undefined);
  if (missing.length) return { sheetName, headerRow: headerIndex + 1, missingColumns: missing.map((c) => INSTITUTION_COLUMN_LABEL[c]), rows: [] };

  const seen = new Map<string, number>();
  const rows: InstitutionRow[] = [];
  for (let i = lastHeaderIndex + 1; i < matrix.length; i++) {
    const cells = matrix[i] ?? [];
    const get = (c: InstitutionColumn) => (cells[map[c] as number] ?? '').trim();
    if (COLUMNS.every((c) => !get(c))) continue;
    const errors: InstitutionRow['errors'] = [];
    const err = (column: InstitutionColumn, message: string) => errors.push({ column, letter: letterOf(map[column] as number), message });

    const inep = digitsOf(get('co_entidade'));
    if (!inep) err('co_entidade', 'Campo obrigatório.');
    else if (!/^\d{8}$/.test(inep)) err('co_entidade', 'O código INEP deve conter 8 dígitos.');
    else if (seen.has(inep)) err('co_entidade', `Código INEP repetido (já informado na linha ${seen.get(inep)}).`);
    else seen.set(inep, i + 1);

    const mun = digitsOf(get('co_municipio'));
    if (!mun) err('co_municipio', 'Campo obrigatório.');
    else if (!/^\d{7}$/.test(mun)) err('co_municipio', 'O código IBGE do município deve conter 7 dígitos.');
    else if (ufCode && Math.floor(Number(mun) / 100000) !== ufCode) err('co_municipio', 'O município informado não pertence à UF da rede de ensino.');

    const nome = get('nome').replace(/\s+/g, ' ');
    if (!nome) err('nome', 'Campo obrigatório.');
    else if (nome.length < 2 || nome.length > 255) err('nome', 'O nome deve ter entre 2 e 255 caracteres.');

    const depRaw = get('dependencia');
    const dep = parseDependencia(depRaw);
    if (dep.error) err('dependencia', dep.error);

    rows.push({ row: i + 1, co_entidade: inep, nome, co_municipio: mun, dependencia: dep.value, dependenciaRaw: depRaw, errors });
  }
  return { sheetName, headerRow: headerIndex + 1, missingColumns: [], rows };
}

function cellText(v: CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return cellText(v.result as CellValue);
    if ('error' in v) return '';
  }
  return String(v).trim();
}

/** Lê o arquivo XLSX: usa a primeira aba em que o cabeçalho do modelo for encontrado */
export async function parseInstitutionWorkbook(
  file: File | ArrayBuffer,
  ufCode?: number | null,
  onProgress?: (done: number, total: number) => void,
): Promise<InstitutionParseResult> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await loadWorkbook(wb, file);
  let first: InstitutionParseResult | null = null;
  for (const ws of wb.worksheets) {
    const width = Math.max(ws.columnCount, 4);
    const total = ws.rowCount;
    const matrix: string[][] = [];
    for (let n = 1; n <= total; n++) {
      if (onProgress && n % 500 === 0) {
        onProgress(n, total);
        // Devolve o controle ao navegador quando a leitura roda fora do worker
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const row = ws.findRow(n);
      const cells: string[] = [];
      if (row) for (let c = 1; c <= width; c++) cells.push(cellText(row.getCell(c).value));
      matrix.push(cells);
    }
    onProgress?.(total, total);
    const result = parseInstitutionRows(matrix, ufCode, ws.name);
    if (!result.missingColumns.length) return result;
    first ??= result;
  }
  if (!first) throw new Error('A planilha não possui abas.');
  return first;
}
