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

export async function fetchImportHistory(): Promise<ImportHistory[]> {
  const { data, error } = await supabase.from('import_history').select('*').order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return (data ?? []) as ImportHistory[];
}
