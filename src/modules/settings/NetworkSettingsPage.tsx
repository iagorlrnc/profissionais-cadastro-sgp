import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Save } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { useAuth } from '@/hooks/useAuth';
import { fetchNetwork, updateNetwork } from '@/services/networks';
import { portalAddress, portalUrl } from '@/lib/portal';
import { errorMessage } from '@/utils/errors';

/** Administrador da rede: nome exibido, abertura do formulário e aviso de privacidade */
export default function NetworkSettingsPage() {
  const { networkId } = useAuth();
  const queryClient = useQueryClient();
  const network = useQuery({ queryKey: ['network', networkId], queryFn: () => fetchNetwork(networkId!), enabled: !!networkId });
  const [draft, setDraft] = useState({ nome: '', form_enabled: true, form_notice: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (network.data) setDraft({ nome: network.data.nome, form_enabled: network.data.form_enabled, form_notice: network.data.form_notice ?? '' });
  }, [network.data]);

  const save = async () => {
    if (!network.data) return;
    if (draft.nome.trim().length < 3) return toast.error('Informe o nome da rede.');
    setSaving(true);
    try {
      await updateNetwork(network.data.id, { nome: draft.nome.trim(), form_enabled: draft.form_enabled, form_notice: draft.form_notice.trim() || null });
      await queryClient.invalidateQueries({ queryKey: ['network'] });
      toast.success('Configurações da rede salvas.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (network.isLoading) return <Spinner />;
  if (network.isError || !network.data) return <ErrorState error={network.error ?? new Error('Rede não encontrada.')} onRetry={() => network.refetch()} />;
  const n = network.data;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Configurações da rede"
        description="Parâmetros do formulário público desta rede. Alterações ficam registradas no histórico."
        actions={<Button icon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void save()}>Salvar</Button>}
      />
      <Card className="mb-6">
        <CardHeader title="Identificação" description={`UF: ${n.sigla.toUpperCase()} · a UF e a situação da rede são definidas pelo superadministrador.`} />
        <div className="grid gap-4 p-5">
          <Field label="Nome da rede" htmlFor="r-nome" required hint="Exibido no cabeçalho do formulário público, no comprovante e no painel.">
            <Input id="r-nome" maxLength={150} value={draft.nome} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} />
          </Field>
          <p className="text-sm text-slate-600">
            Endereço do formulário:{' '}
            <a href={portalUrl({ sigla: n.sigla })} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-brand-700 hover:underline">
              {portalAddress({ sigla: n.sigla })} <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        </div>
      </Card>
      <Card>
        <CardHeader title="Formulário público" />
        <div className="grid gap-4 p-5">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={draft.form_enabled} onChange={(e) => setDraft({ ...draft, form_enabled: e.target.checked })} />
            <span><span className="font-medium text-slate-800">Aceitar novos cadastros</span><span className="block text-xs text-slate-500">Quando desativado, o formulário da rede exibe aviso de indisponibilidade e o backend recusa envios.</span></span>
          </label>
          <Field label="Aviso de privacidade (LGPD)" htmlFor="r-notice" hint="Exibido junto à declaração que o profissional aceita antes de enviar. Se vazio, usa o aviso padrão da plataforma.">
            <Textarea id="r-notice" rows={4} maxLength={2000} value={draft.form_notice} onChange={(e) => setDraft({ ...draft, form_notice: e.target.value })} />
          </Field>
        </div>
      </Card>
    </div>
  );
}
