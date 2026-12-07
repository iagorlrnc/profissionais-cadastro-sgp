import { supabase } from '@/integrations/supabase/client';
import type { ProfessionalFilters } from '@/types';
import { buildCsv, buildXlsx, downloadBlob, timestamp, type ExportRow } from '@/utils/spreadsheet';

export type ExportFormat = 'xlsx' | 'csv';

/** Exporta no layout oficial de 39 colunas; a operação é registrada no histórico pelo backend */
export async function exportProfessionals(filters: ProfessionalFilters, format: ExportFormat, prefix = 'profissionais'): Promise<number> {
  const { data, error } = await supabase.rpc('export_professionals', { p_filters: filters, p_format: format });
  if (error) throw error;
  const rows = (data ?? []) as ExportRow[];
  const blob = format === 'xlsx' ? await buildXlsx(rows) : buildCsv(rows);
  downloadBlob(blob, `${prefix}_${timestamp()}.${format}`);
  return rows.length;
}
