import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Portal } from '@/lib/portal';
import { setPublicNetworkId } from '@/lib/portalState';
import { fetchNetworkBySigla } from '@/services/networks';

const PortalContext = createContext<Portal | null>(null);

export function PortalProvider({ portal, children }: { portal: Portal; children: ReactNode }) {
  return <PortalContext.Provider value={portal}>{children}</PortalContext.Provider>;
}

export function usePortal(): Portal {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal deve ser usado dentro de PortalProvider');
  return ctx;
}

/** Rede do formulário público (pelo subdomínio). `data === null` quando a rede não existe ou está inativa. */
export function usePublicNetwork() {
  const portal = usePortal();
  const sigla = portal.kind === 'rede' ? portal.sigla : null;
  return useQuery({
    queryKey: ['network', 'public', sigla],
    enabled: !!sigla,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const n = await fetchNetworkBySigla(sigla!);
      setPublicNetworkId(n?.id ?? null);
      return n;
    },
  });
}
