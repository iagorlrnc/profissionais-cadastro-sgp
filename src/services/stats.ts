import { supabase } from '@/integrations/supabase/client';
import type { ProfessionalFilters, ProfessionalStats } from '@/types';

export async function fetchStats(filters: ProfessionalFilters): Promise<ProfessionalStats> {
  const { data, error } = await supabase.rpc('professional_stats', { p_filters: filters });
  if (error) throw error;
  return data as ProfessionalStats;
}
