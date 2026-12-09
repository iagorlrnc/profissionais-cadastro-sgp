import { useEffect, useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Input';
import { LoadingIcon, Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useUfs } from '@/hooks/useLookups';
import { fetchNetworks } from '@/services/networks';
import { portalUrl } from '@/lib/portal';

/** Domínio principal: o profissional escolhe o estado e é levado ao subdomínio da rede (ex.: to.dominio.com) */
export default function HomePage() {
  const selectId = useId();
  const networks = useQuery({ queryKey: ['networks', 'public'], queryFn: fetchNetworks, staleTime: 5 * 60 * 1000 });
  const ufs = useUfs();
  const [redirecting, setRedirecting] = useState<string | null>(null);

  // Ao voltar pelo histórico (página restaurada do cache), libera o campo novamente
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => { if (e.persisted) setRedirecting(null); };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  // Um estado por rede ativa, em ordem alfabética do nome do estado
  const options = useMemo(() => {
    const nomes = new Map((ufs.data ?? []).map((u) => [u.code, u.nome]));
    return (networks.data ?? [])
      .filter((n) => n.active)
      .map((n) => ({ sigla: n.sigla, estado: nomes.get(n.uf_code) ?? n.sigla.toUpperCase(), aberto: n.form_enabled }))
      .sort((a, b) => a.estado.localeCompare(b.estado, 'pt-BR'));
  }, [networks.data, ufs.data]);

  const go = (sigla: string) => {
    if (!sigla) return;
    setRedirecting(sigla);
    window.location.assign(portalUrl({ sigla }));
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Cadastro de Profissionais da Educação</h1>
        <p className="mt-2 text-sm text-slate-600">
          Selecione o estado em que você atua para acessar o formulário de cadastro da rede de ensino correspondente.
        </p>
        <Card className="mt-8 p-5 sm:p-6">
          {networks.isLoading || ufs.isLoading ? (
            <Spinner />
          ) : networks.isError ? (
            <ErrorState error={networks.error} onRetry={() => networks.refetch()} />
          ) : !options.length ? (
            <EmptyState title="Nenhuma rede disponível" description="Ainda não há redes de ensino com cadastro disponível." />
          ) : (
            <>
              <label htmlFor={selectId} className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-800">
                <MapPin className="h-4 w-4 text-slate-500" aria-hidden /> Estado em que você atua
              </label>
              <Select id={selectId} value={redirecting ?? ''} disabled={!!redirecting} onChange={(e) => go(e.target.value)}>
                <option value="">Selecione o estado…</option>
                {options.map((o) => (
                  <option key={o.sigla} value={o.sigla}>
                    {o.estado} ({o.sigla.toUpperCase()}){o.aberto ? '' : ' — cadastro suspenso'}
                  </option>
                ))}
              </Select>
              {redirecting ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-slate-600" role="status">
                  <LoadingIcon className="h-4 w-4" /> Abrindo o formulário de {redirecting.toUpperCase()}…
                </p>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  Ao selecionar, você será direcionado ao endereço da rede do estado. Seu estado não aparece na lista? A rede ainda não aderiu à plataforma.
                </p>
              )}
            </>
          )}
        </Card>
      </div>
    </PublicLayout>
  );
}
