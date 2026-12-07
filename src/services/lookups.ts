import { supabase } from '@/integrations/supabase/client';
import type { LookupDomain, LookupItem, Municipio, Uf } from '@/types';

export async function fetchLookups(): Promise<LookupItem[]> {
  const { data, error } = await supabase
    .from('lookup_tables')
    .select('id, domain, code, description, group_label, sort_order, active')
    .order('domain')
    .order('sort_order')
    .order('code');
  if (error) throw error;
  return (data ?? []) as LookupItem[];
}

export async function fetchLookupDomains(): Promise<LookupDomain[]> {
  const { data, error } = await supabase.from('lookup_domains').select('*').order('name');
  if (error) throw error;
  return (data ?? []) as LookupDomain[];
}

export interface LookupInput {
  domain: string;
  code: number;
  description: string;
  group_label: string | null;
  sort_order: number;
  active: boolean;
}

export async function saveLookup(id: string | null, input: LookupInput) {
  const q = id ? supabase.from('lookup_tables').update(input).eq('id', id) : supabase.from('lookup_tables').insert(input);
  const { error } = await q;
  if (error) throw error;
}

export async function deleteLookup(id: string) {
  const { error } = await supabase.from('lookup_tables').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchUfs(): Promise<Uf[]> {
  const { data, error } = await supabase.from('ibge_ufs').select('*').order('nome');
  if (error) throw error;
  return (data ?? []) as Uf[];
}

const IBGE_API = 'https://servicodados.ibge.gov.br/api/v1/localidades';

/** Municípios da UF: base local sincronizada ou, se vazia, API pública do IBGE */
export async function fetchMunicipios(uf: number): Promise<Municipio[]> {
  const { data, error } = await supabase.from('ibge_municipios').select('code, nome, uf_code').eq('uf_code', uf).order('nome');
  if (error) throw error;
  if (data && data.length > 0) return data as Municipio[];
  const res = await fetch(`${IBGE_API}/estados/${uf}/municipios?orderBy=nome`);
  if (!res.ok) throw new Error('Não foi possível carregar os municípios do IBGE.');
  const list = (await res.json()) as { id: number; nome: string }[];
  return list.map((m) => ({ code: m.id, nome: m.nome, uf_code: uf }));
}

/** Sincroniza todos os municípios do Brasil a partir da API do IBGE (somente administrador) */
export async function syncMunicipiosFromIbge(): Promise<number> {
  const res = await fetch(`${IBGE_API}/municipios?view=nivelado`);
  if (!res.ok) throw new Error('A API do IBGE não respondeu. Tente novamente mais tarde.');
  const list = (await res.json()) as { 'municipio-id': number; 'municipio-nome': string; 'UF-id': number }[];
  const rows = list.map((m) => ({ code: m['municipio-id'], nome: m['municipio-nome'], uf_code: m['UF-id'], synced_at: new Date().toISOString() }));
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from('ibge_municipios').upsert(rows.slice(i, i + 1000), { onConflict: 'code' });
    if (error) throw error;
  }
  return rows.length;
}

export async function countMunicipios(): Promise<number> {
  const { count, error } = await supabase.from('ibge_municipios').select('code', { count: 'exact', head: true });
  if (error) throw error;
  return count ?? 0;
}
