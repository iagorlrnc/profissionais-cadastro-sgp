/**
 * Planilha de inconsistências da importação: uma linha por problema encontrado,
 * com a linha da planilha original, a coluna e a descrição do problema.
 * Não inclui CPF, nome nem outros dados pessoais.
 */

export interface Inconsistency {
  /** Linha da planilha importada */
  row: number;
  /** Coluna (letra e identificação); vazio quando o problema é da linha inteira */
  column: string;
  problem: string;
}

export const INCONSISTENCY_HEADER = ['Linha', 'Coluna', 'Problema'] as const;

/** Ordena por linha e coluna, como o usuário vai corrigir a planilha */
export function sortInconsistencies(items: Inconsistency[]): Inconsistency[] {
  return [...items].sort((a, b) => a.row - b.row || a.column.localeCompare(b.column, 'pt-BR', { numeric: true }));
}

export async function buildInconsistencyXlsx(items: Inconsistency[], title: string): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet('Inconsistências', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: INCONSISTENCY_HEADER[0], key: 'row', width: 10 },
    { header: INCONSISTENCY_HEADER[1], key: 'column', width: 46 },
    { header: INCONSISTENCY_HEADER[2], key: 'problem', width: 100 },
  ];
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  header.alignment = { vertical: 'middle' };
  for (const it of sortInconsistencies(items)) ws.addRow({ row: it.row, column: it.column || '—', problem: it.problem });
  ws.getColumn('row').alignment = { horizontal: 'center' };
  ws.autoFilter = { from: 'A1', to: 'C1' };
  wb.title = title;
  // No navegador o exceljs devolve um Uint8Array (às vezes uma visão de um buffer maior):
  // copia para um ArrayBuffer próprio, que pode ser transferido do worker para a página
  const out = (await wb.xlsx.writeBuffer()) as ArrayBuffer | Uint8Array;
  const bytes = out instanceof Uint8Array ? out : new Uint8Array(out);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Nome do arquivo de inconsistências a partir do arquivo importado */
export function inconsistencyFileName(original: string): string {
  const base = original.replace(/\.xlsx$/i, '').replace(/[^\w.\- ]+/g, '_').trim() || 'planilha';
  return `inconsistencias-${base}.xlsx`;
}

/** Erros recusados pelo servidor na gravação, no mesmo formato (linha, coluna, problema) */
export function serverInconsistencies(
  errors: { rows: number[]; message: string; fields: Record<string, string> | null }[],
  columnLabel: (key: string) => string,
): Inconsistency[] {
  const out: Inconsistency[] = [];
  for (const e of errors) {
    const fields = e.fields && Object.keys(e.fields).length ? Object.entries(e.fields) : null;
    for (const row of e.rows) {
      if (fields) for (const [key, msg] of fields) out.push({ row, column: columnLabel(key), problem: `Recusado na gravação: ${msg}` });
      else out.push({ row, column: '', problem: `Recusado na gravação: ${e.message}` });
    }
  }
  return out;
}
