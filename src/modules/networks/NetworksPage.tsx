import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field } from '@/components/ui/Field';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { useUfs } from '@/hooks/useLookups';
import { createNetwork, deleteNetwork, fetchNetworkSummary, updateNetwork, type NetworkInput } from '@/services/networks';
import { portalAddress, portalUrl } from '@/lib/portal';
import type { NetworkSummary } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDateTime } from '@/utils/format';

const fmt = (n: number) => n.toLocaleString('pt-BR');

/** Padrões de uma rede nova: nome a partir do estado e aviso de privacidade (LGPD) */
const NOME_PREFIXO = 'MEC Gestão Presente - ';
const AVISO_PADRAO = 'Os dados informados serão utilizados exclusivamente para a gestão dos profissionais da rede de ensino, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).';

/** Superadmin: redes de ensino (uma por estado, identificada pelo subdomínio com a sigla da UF) */
export default function NetworksPage() {
  const queryClient = useQueryClient();
  const summary = useQuery({ queryKey: ['networks', 'summary'], queryFn: fetchNetworkSummary });
  const [editing, setEditing] = useState<NetworkSummary | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<NetworkSummary | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['networks'] });

  const remove = useMutation({
    mutationFn: (id: string) => deleteNetwork(id),
    onSuccess: () => { toast.success('Rede excluída.'); setToDelete(null); void invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const totals = useMemo(() => (summary.data ?? []).reduce(
    (t, n) => ({ redes: t.redes + 1, ativas: t.ativas + (n.active ? 1 : 0), profissionais: t.profissionais + n.profissionais }),
    { redes: 0, ativas: 0, profissionais: 0 },
  ), [summary.data]);

  const columns: Column<NetworkSummary>[] = [
    {
      key: 'rede', header: 'Rede',
      render: (n) => (
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-700 text-xs font-bold text-white uppercase">{n.sigla}</span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{n.nome}</p>
            <p className="text-xs text-slate-500">{n.uf_nome}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'endereco', header: 'Formulário',
      render: (n) => (
        <a href={portalUrl({ sigla: n.sigla })} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-brand-700 hover:underline">
          {portalAddress({ sigla: n.sigla })} <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      ),
    },
    { key: 'prof', header: 'Profissionais', className: 'text-right', render: (n) => <span className="tabular-nums">{fmt(n.profissionais)}</span> },
    { key: 'ativos', header: 'Com vínculo ativo', className: 'text-right', render: (n) => <span className="tabular-nums">{fmt(n.ativos)}</span> },
    { key: 'usuarios', header: 'Usuários', className: 'text-right', render: (n) => <span className="tabular-nums">{fmt(n.usuarios)}</span> },
    { key: 'ultimo', header: 'Último cadastro', render: (n) => (n.ultimo_cadastro ? formatDateTime(n.ultimo_cadastro) : '—') },
    {
      key: 'status', header: 'Situação',
      render: (n) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={n.active ? 'success' : 'neutral'}>{n.active ? 'Ativa' : 'Inativa'}</Badge>
          {n.active && !n.form_enabled && <Badge tone="warning">Cadastro suspenso</Badge>}
        </div>
      ),
    },
    {
      key: 'acoes', header: '', className: 'text-right',
      render: (n) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" aria-label="Editar" title="Editar" onClick={() => setEditing(n)}><Pencil className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label="Excluir" title="Excluir" className="text-red-600 hover:bg-red-50" onClick={() => setToDelete(n)}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Redes de ensino"
        description={`Cada rede corresponde a um estado e recebe cadastros pelo endereço com a sigla da UF (ex.: ${portalAddress({ sigla: 'to' })}). Os dados de uma rede só são visíveis para os usuários dela e para o superadministrador.`}
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>Nova rede</Button>}
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          ['Redes cadastradas', totals.redes],
          ['Redes ativas', totals.ativas],
          ['Profissionais (todas as redes)', totals.profissionais],
        ].map(([label, value]) => (
          <Card key={label} className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{fmt(Number(value))}</p>
          </Card>
        ))}
      </div>
      <Card>
        <DataTable columns={columns} rows={summary.data} rowKey={(n) => n.id} loading={summary.isLoading} error={summary.error} onRetry={() => summary.refetch()} />
      </Card>
      <NetworkModal
        network={editing}
        usedUfs={(summary.data ?? []).map((n) => n.uf_code)}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void invalidate(); }}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Excluir rede"
        description={`Excluir a rede ${toDelete?.sigla.toUpperCase()} (${toDelete?.nome})? Só é possível excluir redes sem profissionais nem usuários; para encerrar uma rede com dados, desative-a.`}
        confirmLabel="Excluir rede"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

function NetworkModal({ network, usedUfs, onClose, onSaved }: {
  network: NetworkSummary | 'new' | null; usedUfs: number[]; onClose: () => void; onSaved: () => void;
}) {
  const ufs = useUfs();
  const isNew = network === 'new';
  const current = network && network !== 'new' ? network : null;
  const [draft, setDraft] = useState<NetworkInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Rascunho reiniciado a cada abertura
  const [openedFor, setOpenedFor] = useState<typeof network>(null);
  if (network !== openedFor) {
    setOpenedFor(network);
    setError(null);
    setDraft(network === null ? null : current
      ? { uf_code: current.uf_code, sigla: current.sigla, nome: current.nome, form_enabled: current.form_enabled, form_notice: null, active: current.active }
      : { uf_code: 0, sigla: '', nome: '', form_enabled: true, form_notice: AVISO_PADRAO, active: true });
  }

  const pickUf = (code: number) => {
    const uf = ufs.data?.find((u) => u.code === code);
    // O nome padrão acompanha a UF escolhida; um nome digitado pelo usuário é mantido
    setDraft((d) => d && ({ ...d, uf_code: code, sigla: uf?.sigla.toLowerCase() ?? '', nome: !d.nome.trim() || d.nome.startsWith(NOME_PREFIXO) ? (uf ? NOME_PREFIXO + uf.nome : '') : d.nome }));
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.uf_code) return setError('Selecione a UF da rede.');
    if (draft.nome.trim().length < 3) return setError('Informe o nome da rede.');
    setSaving(true);
    setError(null);
    try {
      if (isNew) await createNetwork({ ...draft, nome: draft.nome.trim() });
      else if (current) await updateNetwork(current.id, { nome: draft.nome.trim(), form_enabled: draft.form_enabled, active: draft.active });
      toast.success(isNew ? 'Rede criada. Cadastre agora o administrador da rede em Usuários e permissões.' : 'Rede atualizada.');
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!network && !!draft}
      onClose={onClose}
      title={isNew ? 'Nova rede de ensino' : `Rede ${current?.sigla.toUpperCase()}`}
      description={isNew ? 'A sigla da UF define o subdomínio do formulário público da rede.' : `Criada em ${current ? formatDate(current.created_at) : ''}.`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>{isNew ? 'Criar rede' : 'Salvar'}</Button></>}
    >
      {draft && (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <Field label="Estado (UF)" htmlFor="n-uf" required hint={isNew ? undefined : 'A UF de uma rede existente não pode ser alterada.'}>
            <Select id="n-uf" value={draft.uf_code ? String(draft.uf_code) : ''} disabled={!isNew} onChange={(e) => pickUf(Number(e.target.value))}>
              <option value="">Selecione…</option>
              {ufs.data?.map((u) => (
                <option key={u.code} value={String(u.code)} disabled={isNew && usedUfs.includes(u.code)}>
                  {u.nome} ({u.sigla}){isNew && usedUfs.includes(u.code) ? ' — já cadastrada' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {draft.sigla && (
            <p className="-mt-2 text-xs text-slate-500">
              Formulário: <span className="font-mono text-slate-700">{portalAddress({ sigla: draft.sigla })}</span>
            </p>
          )}
          <Field label="Nome da rede" htmlFor="n-nome" required hint="Exibido no formulário público, no comprovante e no painel da rede.">
            <Input id="n-nome" maxLength={150} value={draft.nome} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} />
          </Field>
          {isNew && (
            <Field label="Aviso de privacidade" htmlFor="n-aviso" hint="Exibido no formulário público junto à declaração que o profissional aceita. O administrador da rede pode alterá-lo depois.">
              <Textarea id="n-aviso" rows={3} maxLength={2000} value={draft.form_notice ?? ''} onChange={(e) => setDraft({ ...draft, form_notice: e.target.value || null })} />
            </Field>
          )}
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={draft.form_enabled} onChange={(e) => setDraft({ ...draft, form_enabled: e.target.checked })} />
            <span><span className="font-medium text-slate-800">Aceitar novos cadastros</span><span className="block text-xs text-slate-500">O formulário público da rede recebe envios.</span></span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
            <span><span className="font-medium text-slate-800">Rede ativa</span><span className="block text-xs text-slate-500">Redes inativas não aparecem no domínio principal e o formulário fica indisponível. Os dados são mantidos.</span></span>
          </label>
        </form>
      )}
    </Modal>
  );
}
