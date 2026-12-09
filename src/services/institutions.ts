import { supabase } from '@/integrations/supabase/client';
import type { DependenciaAdministrativa, ImportError, InstitutionOverview } from '@/types';
import { getPublicNetworkId } from '@/lib/portalState';

export async function fetchPublicInstitutions(): Promise<{ co_entidade: string; nome: string }[]> {
  // No formulário público (anon) a lista é limitada à rede do subdomínio; no painel, a RLS limita à rede do usuário
  let query = supabase.from('institutions').select('co_entidade, nome').eq('active', true).not('nome', 'is', null);
  const network = getPublicNetworkId();
  if (network) query = query.eq('network_id', network);
  const { data, error } = await query.order('nome');
  if (error) throw error;
  return (data ?? []) as { co_entidade: string; nome: string }[];
}

export interface InstitutionQuery {
  search?: string;
  page: number;
  pageSize: number;
  onlyActive?: boolean;
  municipio?: string;
  dependencia?: DependenciaAdministrativa | 'nao_informada' | '';
}

export async function fetchInstitutions(q: InstitutionQuery) {
  let query = supabase.from('institutions_overview').select('*', { count: 'exact' });
  const term = q.search?.trim();
  if (term) {
    const safe = term.replace(/[,()*%]/g, ' ');
    query = /^\d+$/.test(term) ? query.like('co_entidade', `${term}%`) : query.ilike('nome', `%${safe}%`);
  }
  if (q.onlyActive) query = query.eq('active', true);
  if (q.municipio) query = query.eq('co_municipio', Number(q.municipio));
  if (q.dependencia === 'nao_informada') query = query.is('dependencia_administrativa', null);
  else if (q.dependencia) query = query.eq('dependencia_administrativa', q.dependencia);
  const from = (q.page - 1) * q.pageSize;
  const { data, error, count } = await query.order('nome', { ascending: true, nullsFirst: true }).order('co_entidade').range(from, from + q.pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as InstitutionOverview[], total: count ?? 0 };
}

export async function fetchAllInstitutions(): Promise<{ id: string; co_entidade: string; nome: string | null }[]> {
  const { data, error } = await supabase.from('institutions').select('id, co_entidade, nome').order('nome', { nullsFirst: false }).order('co_entidade').limit(5000);
  if (error) throw error;
  return (data ?? []) as { id: string; co_entidade: string; nome: string | null }[];
}

export interface InstitutionInput {
  co_entidade: string;
  nome: string | null;
  dependencia_administrativa: DependenciaAdministrativa;
  co_municipio: number | null;
  active: boolean;
}

export async function saveInstitution(id: string | null, input: InstitutionInput) {
  const q = id ? supabase.from('institutions').update(input).eq('id', id) : supabase.from('institutions').insert(input);
  const { error } = await q;
  if (error) {
    if (error.code === '23505') throw new Error('Já existe uma instituição com este código INEP.');
    throw error;
  }
}

export async function deleteInstitution(id: string) {
  const { error } = await supabase.from('institutions').delete().eq('id', id);
  if (error) {
    if (error.code === '23503') throw new Error('A instituição possui vínculos registrados e não pode ser excluída. Desative-a.');
    throw error;
  }
}

/** Códigos INEP já registrados na rede, com o total de profissionais vinculados (prévia da importação) */
export async function fetchInstitutionCodes(): Promise<Map<string, { nome: string | null; vinculos: number }>> {
  const out = new Map<string, { nome: string | null; vinculos: number }>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('institutions_overview').select('co_entidade, nome, total_vinculos').order('co_entidade').range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of (data ?? []) as { co_entidade: string; nome: string | null; total_vinculos: number }[]) out.set(r.co_entidade, { nome: r.nome, vinculos: r.total_vinculos });
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export interface InstitutionImportRecord {
  row: number;
  co_entidade: string;
  nome: string;
  co_municipio: number;
  dependencia: DependenciaAdministrativa | 'nao_informada';
}

export interface InstitutionImportSummary {
  import_id: string;
  inserted: number;
  updated: number;
  /** Profissionais vinculados às instituições importadas (mesmo código INEP) */
  links_created: number;
  failed: number;
  errors: ImportError[];
}

/** Envia as instituições válidas em lotes; o backend valida novamente cada linha */
export async function runInstitutionImport(fileName: string, records: InstitutionImportRecord[], totalRows: number, onProgress?: (done: number) => void): Promise<InstitutionImportSummary> {
  const BATCH = 500;
  const acc: InstitutionImportSummary = { import_id: '', inserted: 0, updated: 0, links_created: 0, failed: 0, errors: [] };
  if (records.length === 0) throw new Error('Não há registros válidos para importar.');
  for (let i = 0; i < records.length; i += BATCH) {
    const { data, error } = await supabase.rpc('import_institutions', {
      p_import_id: acc.import_id || null,
      p_file_name: fileName,
      p_records: records.slice(i, i + BATCH),
      p_total_rows: totalRows,
      p_final: i + BATCH >= records.length,
    });
    if (error) throw error;
    const r = data as InstitutionImportSummary;
    acc.import_id = r.import_id;
    acc.inserted += r.inserted;
    acc.updated += r.updated;
    acc.links_created += r.links_created;
    acc.failed += r.failed;
    acc.errors.push(...r.errors);
    onProgress?.(Math.min(records.length, i + BATCH));
  }
  return acc;
}
