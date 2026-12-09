import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useMunicipios } from '@/hooks/useLookups';
import { fetchNetwork } from '@/services/networks';

/** Municípios (IBGE) da UF da rede do usuário logado no painel do consultor */
export function useNetworkMunicipios(enabled = true) {
  const { networkId } = useAuth();
  const network = useQuery({
    queryKey: ['network', networkId],
    queryFn: () => fetchNetwork(networkId!),
    enabled: enabled && !!networkId,
    staleTime: 5 * 60 * 1000,
  });
  const ufCode = enabled ? (network.data?.uf_code ?? null) : null;
  const municipios = useMunicipios(ufCode);
  return {
    ufCode,
    municipios: municipios.data ?? [],
    isLoading: network.isLoading || municipios.isLoading,
    isError: network.isError || municipios.isError,
  };
}
