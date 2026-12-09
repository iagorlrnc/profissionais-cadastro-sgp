import type { Workbook } from 'exceljs';

export const UNREADABLE_FILE = 'Não foi possível ler o arquivo. Verifique se é uma planilha .xlsx válida.';

/**
 * Remove as notas (comentários) das células, que não são usadas na importação, e ajusta caminhos absolutos.
 * Alguns programas gravam as notas em caminhos que o exceljs não reconhece
 * (ex.: /xl/comments/comment1.xml, com caminho absoluto) e a leitura falha por isso.
 */
async function withoutCellNotes(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const NOTE_TYPES = /\/relationships\/(comments|vmlDrawing)"/;
  for (const name of Object.keys(zip.files)) {
    const rels = name.match(/^xl\/worksheets\/_rels\/(.+)\.rels$/);
    if (!rels) continue;
    const xml = await zip.file(name)!.async('string');
    const removed: string[] = [];
    const cleaned = xml
      .replace(/<Relationship\b[^>]*\/>/g, (rel) => {
        if (!NOTE_TYPES.test(rel)) return rel;
        const id = rel.match(/\bId="([^"]+)"/)?.[1];
        if (id) removed.push(id);
        return '';
      })
      // Caminhos absolutos (/xl/tables/table1.xml) viram relativos à aba (../tables/table1.xml)
      .replace(/\bTarget="\/xl\//g, 'Target="../');
    if (cleaned === xml) continue;
    zip.file(name, cleaned);
    if (!removed.length) continue;
    const sheetName = `xl/worksheets/${rels[1]}`;
    const sheet = zip.file(sheetName);
    if (sheet) zip.file(sheetName, (await sheet.async('string')).replace(/<legacyDrawing\b[^>]*\/>/g, ''));
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

/** Carrega o XLSX; se falhar, tenta de novo sem as notas das células antes de recusar o arquivo */
export async function loadWorkbook(wb: Workbook, file: File | ArrayBuffer): Promise<void> {
  const buffer = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  // O exceljs pode consumir o buffer; guarda uma cópia para a segunda tentativa
  const copy = buffer.slice(0);
  try {
    await wb.xlsx.load(buffer);
    return;
  } catch {
    // tenta sem as notas abaixo
  }
  try {
    await wb.xlsx.load(await withoutCellNotes(copy));
  } catch {
    throw new Error(UNREADABLE_FILE);
  }
}
