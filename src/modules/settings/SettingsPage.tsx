import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { useSettings, type AppSettings } from '@/hooks/useSettings';
import { updateSetting } from '@/services/settings';
import { errorMessage } from '@/utils/errors';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { settings, isLoading, isError, error, refetch } = useSettings();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(settings), [settings]);

  const save = async () => {
    if (draft.org_name.trim().length < 3) return toast.error('Informe o nome da plataforma.');
    setSaving(true);
    try {
      const changes = (['org_name', 'public_form_enabled', 'public_form_notice'] as (keyof AppSettings)[]).filter((k) => draft[k] !== settings[k]);
      for (const k of changes) await updateSetting(k, typeof draft[k] === 'string' ? (draft[k] as string).trim() : draft[k]);
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      toast.success(changes.length ? 'Configurações salvas.' : 'Nenhuma alteração.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <Spinner />;
  if (isError) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="max-w-3xl">
      <PageHeader title="Configurações da plataforma" description="Parâmetros que valem para todas as redes. As configurações de cada rede (nome e formulário) ficam com o administrador da rede ou em Redes de ensino." actions={<Button icon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void save()}>Salvar</Button>} />
      <Card className="mb-6">
        <CardHeader title="Identificação" />
        <div className="grid gap-4 p-5">
          <Field label="Nome da plataforma" htmlFor="s-org" required hint="Exibido no domínio principal e nos painéis.">
            <Input id="s-org" maxLength={150} value={draft.org_name} onChange={(e) => setDraft({ ...draft, org_name: e.target.value })} />
          </Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Formulários públicos (todas as redes)" />
        <div className="grid gap-4 p-5">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={draft.public_form_enabled} onChange={(e) => setDraft({ ...draft, public_form_enabled: e.target.checked })} />
            <span><span className="font-medium text-slate-800">Aceitar novos cadastros na plataforma</span><span className="block text-xs text-slate-500">Chave geral: quando desativada, os formulários de todas as redes ficam indisponíveis, mesmo que a rede esteja com o cadastro aberto.</span></span>
          </label>
          <Field label="Aviso de privacidade padrão (LGPD)" htmlFor="s-notice" hint="Usado pelas redes que não definiram um aviso próprio.">
            <Textarea id="s-notice" rows={4} maxLength={1000} value={draft.public_form_notice} onChange={(e) => setDraft({ ...draft, public_form_notice: e.target.value })} />
          </Field>
        </div>
      </Card>
    </div>
  );
}
