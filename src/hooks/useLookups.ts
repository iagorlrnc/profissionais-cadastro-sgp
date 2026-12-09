import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchLookups, fetchMunicipios, fetchUfs } from '@/services/lookups';
import type { DomainKey } from '@/schemas/fields';
import type { LookupItem } from '@/types';

export function useLookups() {
  const query = useQuery({ queryKey: ['lookups'], queryFn: fetchLookups, staleTime: 10 * 60 * 1000 });

  const byDomain = useMemo(() => {
    const map = new Map<string, LookupItem[]>();
    for (const item of query.data ?? []) {
      const list = map.get(item.domain) ?? [];
      list.push(item);
      map.set(item.domain, list);
    }
    return map;
  }, [query.data]);

  const options = useCallback(
    (domain: DomainKey, includeInactive = false) => (byDomain.get(domain) ?? []).filter((i) => includeInactive || i.active),
    [byDomain],
  );

  const label = useCallback(
    (domain: DomainKey, code: number | string | null | undefined) => {
      if (code === null || code === undefined || code === '') return '—';
      const item = (byDomain.get(domain) ?? []).find((i) => i.code === Number(code));
      return item ? item.description : `Código ${code}`;
    },
    [byDomain],
  );

  return { ...query, options, label };
}

export function useUfs(enabled = true) {
  return useQuery({ queryKey: ['ibge', 'ufs'], queryFn: fetchUfs, enabled, staleTime: Infinity });
}

export function useMunicipios(uf: number | null) {
  return useQuery({
    queryKey: ['ibge', 'municipios', uf],
    queryFn: () => fetchMunicipios(uf as number),
    enabled: !!uf,
    staleTime: 60 * 60 * 1000,
  });
}
