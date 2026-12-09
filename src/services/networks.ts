import { supabase } from '@/integrations/supabase/client';
import type { Network, NetworkSummary } from '@/types';

const COLUMNS = 'id, uf_code, sigla, nome, form_enabled, form_notice, active, created_at, updated_at';

/** Rede pela sigla do subdomínio (leitura pública: somente redes ativas) */
export async function fetchNetworkBySigla(sigla: string): Promise<Network | null> {
  const { data, error } = await supabase.from('networks').select(COLUMNS).eq('sigla', sigla.toLowerCase()).maybeSingle();
  if (error) throw error;
  return (data as Network | null) ?? null;
}

export async function fetchNetworks(): Promise<Network[]> {
  const { data, error } = await supabase.from('networks').select(COLUMNS).order('sigla');
  if (error) throw error;
  return (data ?? []) as Network[];
}

export async function fetchNetwork(id: string): Promise<Network | null> {
  const { data, error } = await supabase.from('networks').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Network | null) ?? null;
}

export async function fetchNetworkSummary(): Promise<NetworkSummary[]> {
  const { data, error } = await supabase.rpc('network_summary');
  if (error) throw error;
  return (data ?? []) as NetworkSummary[];
}

export interface NetworkInput {
  uf_code: number;
  sigla: string;
  nome: string;
  form_enabled: boolean;
  form_notice: string | null;
  active: boolean;
}

export async function createNetwork(input: NetworkInput) {
  const { error } = await supabase.from('networks').insert(input);
  if (error) {
    if (error.code === '23505') throw new Error('Já existe uma rede para esta UF.');
    throw error;
  }
}

export async function updateNetwork(id: string, patch: Partial<NetworkInput>) {
  const { error, count } = await supabase.from('networks').update(patch, { count: 'exact' }).eq('id', id);
  if (error) throw error;
  if (!count) throw new Error('Você não tem permissão para alterar esta rede.');
}

export async function deleteNetwork(id: string) {
  const { error } = await supabase.from('networks').delete().eq('id', id);
  if (error) {
    if (error.code === '23503') throw new Error('A rede possui profissionais ou usuários vinculados e não pode ser excluída. Desative-a.');
    throw error;
  }
}
