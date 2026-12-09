import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, FileDown, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { ProfessionalForm } from '@/components/forms/ProfessionalForm';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/States';
import { useSettings } from '@/hooks/useSettings';
import { usePublicNetwork } from '@/hooks/usePortal';
import { submitPublicRegistration } from '@/services/professionals';
import { emptyFormValues, toLinkPayloads, toProfessionalPayload, type FormValues } from '@/schemas/professional';
import { formatDateTime } from '@/utils/format';
import { downloadBlob } from '@/utils/spreadsheet';
import { buildReceiptData, buildReceiptPdf, receiptFileName, type ReceiptContext, type ReceiptData } from '@/utils/receiptPdf';
import { fetchLookups, fetchMunicipios, fetchUfs } from '@/services/lookups';
import { fetchPublicInstitutions } from '@/services/institutions';

export default function RegistrationPage() {
  const { settings, isLoading: loadingSettings } = useSettings();
  const networkQuery = usePublicNetwork();
  const network = networkQuery.data ?? null;
  const isLoading = loadingSettings || networkQuery.isLoading;
  // Rascunho separado por rede (o mesmo navegador pode abrir formulários de estados diferentes)
  const draftKey = `sgp:cadastro-publico:${network?.sigla ?? 'rede'}:rascunho`;
  const formOpen = settings.public_form_enabled && !!network?.form_enabled;
  const notice = network?.form_notice || settings.public_form_notice;
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{ protocolo: string; registrado_em: string; receipt: ReceiptData | null } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [formKey, setFormKey] = useState(0);
  // A UF da rede vem pré-selecionada no endereço
  const initial = useMemo(
    () => (network ? { ...emptyFormValues(true), profissional_co_uf_res: String(network.uf_code) } : undefined),
    [network],
  );

  /** Descrições dos códigos (já carregadas pelo formulário; em caso de falha o PDF mostra os códigos) */
  const receiptContext = async (values: FormValues): Promise<ReceiptContext> => {
    const uf = Number(values.profissional_co_uf_res) || null;
    const safe = <T,>(promise: Promise<T[]>) => promise.catch(() => [] as T[]);
    const [lookups, ufs, municipios, institutions] = await Promise.all([
      safe(queryClient.fetchQuery({ queryKey: ['lookups'], queryFn: fetchLookups, staleTime: 10 * 60 * 1000 })),
      safe(queryClient.fetchQuery({ queryKey: ['ibge', 'ufs'], queryFn: fetchUfs, staleTime: Infinity })),
      uf ? safe(queryClient.fetchQuery({ queryKey: ['ibge', 'municipios', uf], queryFn: () => fetchMunicipios(uf), staleTime: 60 * 60 * 1000 })) : Promise.resolve([]),
      safe(queryClient.fetchQuery({ queryKey: ['institutions', 'public'], queryFn: fetchPublicInstitutions, staleTime: 10 * 60 * 1000 })),
    ]);
    return { lookups, ufs, municipios, institutions };
  };

  const downloadReceipt = async (receipt: ReceiptData, auto = false) => {
    setDownloading(true);
    try {
      downloadBlob(await buildReceiptPdf(receipt), receiptFileName(receipt.protocolo));
    } catch {
      toast.error(auto ? 'Não foi possível gerar o comprovante automaticamente. Use o botão "Baixar comprovante (PDF)".' : 'Não foi possível gerar o comprovante. Tente novamente.');
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmit = async (values: FormValues) => {
    if (!network) throw new Error('Rede de ensino não encontrada.');
    const r = await submitPublicRegistration(network.sigla, toProfessionalPayload(values), toLinkPayloads(values));
    // O comprovante fica só em memória, para a própria pessoa baixar o que acabou de enviar
    let receipt: ReceiptData | null = null;
    try {
      receipt = buildReceiptData(values, await receiptContext(values), { orgName: r.rede || network.nome, protocolo: r.protocolo, registradoEm: r.registrado_em });
    } catch {
      receipt = null;
    }
    setResult({ ...r, receipt });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (receipt) void downloadReceipt(receipt, true);
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {result ? (
          <Card className="mx-auto max-w-xl animate-slide-up px-6 py-10 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h1 className="mt-4 text-xl font-semibold text-slate-900">Cadastro enviado com sucesso</h1>
            <p className="mt-2 text-sm text-slate-600">Seus dados foram registrados e serão analisados pela equipe responsável.</p>
            <div className="mx-auto mt-6 max-w-xs rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 uppercase">Protocolo</p>
              <p className="mt-0.5 font-mono text-lg font-semibold tracking-wider text-slate-900">{result.protocolo}</p>
              <p className="mt-1 text-xs text-slate-500">{formatDateTime(result.registrado_em)}</p>
            </div>
            <p className="mt-6 text-xs text-slate-500">O comprovante em PDF com seus dados e o número do protocolo foi gerado para download. Guarde-o: para corrigir informações, procure a secretaria de educação informando o protocolo.</p>
            <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
              {result.receipt && (
                <Button icon={<FileDown className="h-4 w-4" />} loading={downloading} onClick={() => void downloadReceipt(result.receipt!)}>
                  Baixar comprovante (PDF)
                </Button>
              )}
              <Button variant="secondary" onClick={() => { setResult(null); setFormKey((k) => k + 1); }}>Novo cadastro</Button>
            </div>
          </Card>
        ) : (
          <>
            <div className="mb-6 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Cadastro de Profissional da Educação</h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-600">
                  Preencha as cinco etapas com seus dados pessoais, endereço, características, formação e vínculo com a rede de ensino. O preenchimento leva cerca de 10 minutos.
                </p>
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500">
                <li className="flex items-center gap-1.5"><ClipboardList className="h-4 w-4 text-brand-600" /> 5 etapas</li>
                <li className="flex items-center gap-1.5"><Lock className="h-4 w-4 text-brand-600" /> Conexão segura</li>
                <li className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand-600" /> LGPD</li>
              </ul>
            </div>
            {isLoading ? (
              <Spinner />
            ) : networkQuery.isError ? (
              <Card><EmptyState title="Não foi possível carregar o formulário" description="Verifique sua conexão e recarregue a página." /></Card>
            ) : !network ? (
              <Card><EmptyState title="Rede de ensino não encontrada" description="Este endereço não corresponde a uma rede de ensino ativa na plataforma. Confira o endereço informado pela secretaria de educação." /></Card>
            ) : !formOpen ? (
              <Card><EmptyState title="Cadastro temporariamente indisponível" description="O período de cadastro está encerrado ou suspenso. Procure a secretaria de educação para mais informações." /></Card>
            ) : (
              <ProfessionalForm
                key={formKey}
                mode="public"
                initialValues={initial}
                draftKey={draftKey}
                onSubmit={handleSubmit}
                consent={`Declaro que as informações prestadas são verdadeiras. ${notice ?? ''}`.trim()}
              />
            )}
            <p className="mt-4 text-center text-xs text-slate-400">
              O rascunho é guardado apenas neste navegador por até 7 dias. Não utilize “Salvar e continuar depois” em computadores compartilhados.
            </p>
          </>
        )}
      </div>
    </PublicLayout>
  );
}
