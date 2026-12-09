import { supabase } from '@/integrations/supabase/client';
import type { ImportError, ImportHistory } from '@/types';
import type { ImportGroup } from '@/utils/spreadsheet';

export async function fetchExistingCpfs(cpfs: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < cpfs.length; i += 500) {
    const { data, error } = await supabase.rpc('existing_cpfs', { p_cpfs: cpfs.slice(i, i + 500) });
    if (error) throw error;
    for (const c of (data ?? []) as string[]) out.add(c);
  }
  return out;
}

export interface ImportSummary {
  import_id: string;
  inserted: number;
  updated: number;
  links_created: number;
  skipped: number;
  failed: number;
  errors: ImportError[];
}

/** Envia os registros válidos em lotes; o backend valida novamente cada registro */
export async function runImport(fileName: string, mode: 'skip' | 'update', groups: ImportGroup[], totalRows: number, onProgress?: (done: number) => void): Promise<ImportSummary> {
  const BATCH = 200;
  const acc: ImportSummary = { import_id: '', inserted: 0, updated: 0, links_created: 0, skipped: 0, failed: 0, errors: [] };
  if (groups.length === 0) throw new Error('Não há registros válidos para importar.');
  for (let i = 0; i < groups.length; i += BATCH) {
    const chunk = groups.slice(i, i + BATCH).map((g) => ({ rows: g.rows, professional: g.professional, links: g.links }));
    const { data, error } = await supabase.rpc('import_professionals', {
      p_import_id: acc.import_id || null,
      p_file_name: fileName,
      p_mode: mode,
      p_records: chunk,
      p_total_rows: totalRows,
      p_final: i + BATCH >= groups.length,
    });
    if (error) throw error;
    const r = data as ImportSummary;
    acc.import_id = r.import_id;
    acc.inserted += r.inserted;
    acc.updated += r.updated;
    acc.links_created += r.links_created;
    acc.skipped += r.skipped;
    acc.failed += r.failed;
    acc.errors.push(...r.errors);
    onProgress?.(Math.min(groups.length, i + BATCH));
  }
  return acc;
}

export async function fetchImportHistory(kind: ImportHistory['kind'] = 'profissionais'): Promise<ImportHistory[]> {
  const { data, error } = await supabase.from('import_history').select('*').eq('kind', kind).order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return (data ?? []) as ImportHistory[];
}

const IMPORT_BUCKET = 'importacoes';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Guarda no histórico a planilha enviada e a planilha de inconsistências (bucket privado da rede).
 * Só quem fez a importação envia; os arquivos não podem ser substituídos nem apagados pelo app.
 */
export async function saveImportFiles(importId: string, file: File, inconsistencies: { blob: Blob; total: number } | null): Promise<void> {
  const { data: hist, error: histError } = await supabase.from('import_history').select('network_id').eq('id', importId).single();
  if (histError) throw histError;
  const dir = `${hist.network_id}/${importId}`;
  const storage = supabase.storage.from(IMPORT_BUCKET);
  const sent = await storage.upload(`${dir}/planilha.xlsx`, file, { contentType: XLSX_TYPE, upsert: false });
  if (sent.error) throw sent.error;
  if (inconsistencies) {
    const inc = await storage.upload(`${dir}/inconsistencias.xlsx`, inconsistencies.blob, { contentType: XLSX_TYPE, upsert: false });
    if (inc.error) throw inc.error;
  }
  const { error } = await supabase.rpc('register_import_files', { p_import_id: importId, p_inconsistencias_total: inconsistencies?.total ?? 0 });
  if (error) throw error;
}

/** Baixa um arquivo guardado no histórico de importações */
export async function downloadImportFile(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(IMPORT_BUCKET).download(path);
  if (error) throw error;
  return data;
}
