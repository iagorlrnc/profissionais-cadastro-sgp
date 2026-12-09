import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchSettings } from '@/services/settings';

export interface AppSettings {
  org_name: string;
  public_form_enabled: boolean;
  public_form_notice: string;
  default_uf: number | null;
}

const DEFAULTS: AppSettings = {
  org_name: 'MEC Gestão Presente',
  public_form_enabled: true,
  public_form_notice: '',
  default_uf: null,
};

export function useSettings() {
  const query = useQuery({ queryKey: ['settings'], queryFn: fetchSettings, staleTime: 5 * 60 * 1000 });
  const settings = useMemo<AppSettings>(() => {
    const out: Record<string, unknown> = { ...DEFAULTS };
    for (const s of query.data ?? []) {
      if (s.value === null || s.value === undefined) continue;
      // Nome em branco no banco não substitui o padrão
      if (s.key === 'org_name' && (typeof s.value !== 'string' || !s.value.trim())) continue;
      out[s.key] = s.value;
    }
    return out as unknown as AppSettings;
  }, [query.data]);
  return { ...query, settings };
}
