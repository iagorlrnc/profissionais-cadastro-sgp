import { supabase } from '@/integrations/supabase/client';
import type { SystemSetting } from '@/types';

export async function fetchSettings(): Promise<SystemSetting[]> {
  const { data, error } = await supabase.from('system_settings').select('*').order('key');
  if (error) throw error;
  return (data ?? []) as SystemSetting[];
}

export async function updateSetting(key: string, value: unknown) {
  const { error } = await supabase.from('system_settings').update({ value }).eq('key', key);
  if (error) throw error;
}
