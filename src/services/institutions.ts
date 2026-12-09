import { supabase } from '@/integrations/supabase/client';
import type { InstitutionOverview } from '@/types';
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
}

export async function fetchInstitutions(q: InstitutionQuery) {
  let query = supabase.from('institutions_overview').select('*', { count: 'exact' });
  const term = q.search?.trim();
  if (term) {
    const safe = term.replace(/[,()*%]/g, ' ');
    query = /^\d+$/.test(term) ? query.like('co_entidade', `${term}%`) : query.ilike('nome', `%${safe}%`);
  }
  if (q.onlyActive) query = query.eq('active', true);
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
  tipo: 'escola' | 'rede';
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
