import { supabase } from '@/integrations/supabase/client';
import type { ProfessionalFilters, ProfessionalStats } from '@/types';

export async function fetchStats(filters: ProfessionalFilters): Promise<ProfessionalStats> {
  const { data, error } = await supabase.rpc('professional_stats', { p_filters: filters });
  if (error) throw error;
  const stats = data as ProfessionalStats;
  // Área de conhecimento em branco (permitida quando o tipo de formação é 0) conta como "Não informada" (código 0)
  const area = stats.por_area_conhecimento ?? [];
  const blank = area.filter((i) => i.code === null);
  if (blank.length) {
    const rest = area.filter((i) => i.code !== null);
    const extra = blank.reduce((n, i) => n + i.total, 0);
    const zero = rest.find((i) => Number(i.code) === 0);
    if (zero) zero.total += extra;
    else rest.push({ code: 0, label: 'Não informada', total: extra });
    stats.por_area_conhecimento = rest.sort((a, b) => b.total - a.total);
  }
  return stats;
}
