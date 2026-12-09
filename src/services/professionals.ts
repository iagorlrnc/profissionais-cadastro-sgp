import { supabase } from '@/integrations/supabase/client';
import type { Professional, ProfessionalFilters, ProfessionalLink, ProfessionalOverview, LinkOverview } from '@/types';
import type { SortState } from '@/components/tables/DataTable';

export interface ListParams {
  filters: ProfessionalFilters;
  sort: SortState;
  page: number;
  pageSize: number;
}

/** Listagem paginada — mesmos critérios de private.filtered_professionals (exportação/estatísticas) */
/** Protocolo do cadastro: 10 caracteres hexadecimais (ex.: BE87451AE6) */
const PROTOCOLO_RE = /^[0-9a-f]{10}$/i;

export async function listProfessionals({ filters: f, sort, page, pageSize }: ListParams) {
  let q = supabase.from('professionals_overview').select('*', { count: 'exact' });
  const term = f.search?.trim();
  if (term) {
    const digits = term.replace(/\D/g, '');
    if (PROTOCOLO_RE.test(term)) {
      const pr = term.toUpperCase();
      q = /^\d+$/.test(term) ? q.or(`protocolo.eq.${pr},profissional_cpf.like.${pr}*`) : q.eq('protocolo', pr);
    } else if (/^[0-9.\- ]+$/.test(term) && digits.length >= 3) {
      q = q.like('profissional_cpf', `${digits}%`);
    } else {
      const safe = term.replace(/[,()*%\\]/g, ' ').trim();
      q = q.or(`profissional_nome.ilike.*${safe}*,profissional_nome_social.ilike.*${safe}*`);
    }
  }
  if (f.rede) q = q.eq('network_id', f.rede);
  if (f.municipio) q = q.eq('profissional_co_municipio_res', Number(f.municipio));
  if (f.escolaridade) q = q.eq('co_nivel_escolaridade', Number(f.escolaridade));
  if (f.entidade) q = q.contains('entidades', [f.entidade]);
  if (f.dependencia) q = q.contains('dependencias', [f.dependencia]);
  if (f.situacao) q = q.contains('situacoes', [Number(f.situacao)]);
  if (f.tipo_vinculo) q = q.contains('tipos_vinculo', [Number(f.tipo_vinculo)]);
  if (f.ativos) q = q.eq('ativo', true);
  if (f.created_from) q = q.gte('created_at', f.created_from);
  if (f.created_to) {
    const d = new Date(`${f.created_to}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    q = q.lt('created_at', d.toISOString().slice(0, 10));
  }
  const from = (page - 1) * pageSize;
  const { data, error, count } = await q
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order('id')
    .range(from, from + pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as ProfessionalOverview[], total: count ?? 0 };
}

export async function getProfessional(id: string): Promise<Professional> {
  const { data, error } = await supabase.from('professionals').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Profissional não encontrado.');
  return data as Professional;
}

export async function getProfessionalLinks(id: string): Promise<LinkOverview[]> {
  const { data, error } = await supabase
    .from('links_overview')
    .select('*')
    .eq('professional_id', id)
    .order('ativo', { ascending: false })
    .order('data_inicio_vinculo_profissional_rede', { ascending: false });
  if (error) throw error;
  return (data ?? []) as LinkOverview[];
}


export async function saveProfessional(id: string | null, professional: Record<string, unknown>, link: Record<string, unknown> | Record<string, unknown>[] | null): Promise<string> {
  const { data, error } = await supabase.rpc('save_professional', { p_id: id, p_professional: professional, p_link: link });
  if (error) throw error;
  return data as string;
}

export async function deleteProfessional(id: string) {
  const { error, count } = await supabase.from('professionals').delete({ count: 'exact' }).eq('id', id);
  if (error) throw error;
  if (!count) throw new Error('Você não tem permissão para excluir este cadastro.');
}

/** Cadastro pelo formulário público; `rede` é a sigla do subdomínio (to, ma, sp...) */
export async function submitPublicRegistration(rede: string, professional: Record<string, unknown>, link: Record<string, unknown> | Record<string, unknown>[]) {
  const { data, error } = await supabase.rpc('submit_public_registration', { p_rede: rede, p_professional: professional, p_link: link });
  if (error) throw error;
  // Recusas (validação, CPF já cadastrado, limite de envios) vêm no campo "error", no formato do PostgREST
  const res = data as { protocolo: string; registrado_em: string; rede: string } & {
    error?: { message: string; code?: string; details?: string | null; hint?: string | null };
  };
  if (res?.error) throw Object.assign(new Error(res.error.message), res.error);
  return res;
}

// ---------------------------------------------------------------- vínculos
export interface LinkListParams {
  search?: string;
  entidade?: string;
  situacao?: string;
  funcao?: string;
  page: number;
  pageSize: number;
  sort: SortState;
}

export async function listLinks(p: LinkListParams) {
  let q = supabase.from('links_overview').select('*', { count: 'exact' });
  const term = p.search?.trim();
  if (term) {
    const digits = term.replace(/\D/g, '');
    if (PROTOCOLO_RE.test(term)) {
      const pr = term.toUpperCase();
      q = /^\d+$/.test(term) ? q.or(`protocolo.eq.${pr},profissional_cpf.like.${pr}*`) : q.eq('protocolo', pr);
    } else if (/^[0-9.\- ]+$/.test(term) && digits.length >= 3) q = q.like('profissional_cpf', `${digits}%`);
    else q = q.ilike('profissional_nome', `%${term.replace(/[,()*%\\]/g, ' ')}%`);
  }
  if (p.entidade) q = q.eq('co_entidade', p.entidade);
  if (p.situacao) q = q.eq('situacao_vinculo_profissional_rede', Number(p.situacao));
  if (p.funcao) q = q.eq('co_funcao', Number(p.funcao));
  const from = (p.page - 1) * p.pageSize;
  const { data, error, count } = await q.order(p.sort.column, { ascending: p.sort.ascending, nullsFirst: false }).order('id').range(from, from + p.pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as LinkOverview[], total: count ?? 0 };
}

export async function saveLink(professionalId: string, link: Record<string, unknown>, linkId: string | null) {
  const { error } = await supabase.rpc('save_link', { p_professional_id: professionalId, p_link: link, p_link_id: linkId });
  if (error) throw error;
}

export async function deleteLink(id: string) {
  const { error, count } = await supabase.from('professional_links').delete({ count: 'exact' }).eq('id', id);
  if (error) throw error;
  if (!count) throw new Error('Você não tem permissão para excluir este vínculo.');
}

export type { ProfessionalLink };
