import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MapPinned, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Spinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { countMunicipios, deleteLookup, fetchLookupDomains, saveLookup, syncMunicipiosFromIbge } from '@/services/lookups';
import { useLookups } from '@/hooks/useLookups';
import type { LookupDomain, LookupItem } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatNumber } from '@/utils/format';
import { cn } from '@/utils/cn';

const schema = z.object({
  code: z.string().regex(/^\d{1,4}$/, 'Código numérico (até 4 dígitos).'),
  description: z.string().trim().min(1, 'Informe a descrição oficial.').max(300),
  group_label: z.string().max(100).optional(),
  sort_order: z.string().regex(/^\d{1,4}$/, 'Número inteiro.'),
  active: z.boolean(),
});
type Values = z.infer<typeof schema>;

export default function LookupTablesPage() {
  const queryClient = useQueryClient();
  const domains = useQuery({ queryKey: ['lookup-domains'], queryFn: fetchLookupDomains });
  const lookups = useLookups();
  const [selected, setSelected] = useState<string>('sexo');
  const [editing, setEditing] = useState<LookupItem | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<LookupItem | null>(null);
  const domain = domains.data?.find((d) => d.domain === selected);
  const items = useMemo(() => (lookups.data ?? []).filter((i) => i.domain === selected), [lookups.data, selected]);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['lookups'] });

  const remove = useMutation({
    mutationFn: (id: string) => deleteLookup(id),
    onSuccess: () => { toast.success('Código excluído.'); setToDelete(null); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (i: LookupItem) => saveLookup(i.id, { domain: i.domain, code: i.code, description: i.description, group_label: i.group_label, sort_order: i.sort_order, active: !i.active }),
    onSuccess: invalidate,
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (domains.isLoading || lookups.isLoading) return <Spinner />;
  if (domains.isError) return <ErrorState error={domains.error} onRetry={() => domains.refetch()} />;

  return (
    <div>
      <PageHeader title="Tabelas auxiliares" description="Códigos oficiais e descrições usados no formulário, na importação e nos relatórios. Os valores iniciais foram transcritos da planilha oficial." />
      <MunicipiosSync />
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit p-2">
          <nav className="flex flex-col gap-0.5">
            {domains.data?.map((d) => (
              <button
                key={d.domain}
                type="button"
                onClick={() => setSelected(d.domain)}
                className={cn('rounded-md px-3 py-2 text-left text-sm transition-colors', selected === d.domain ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-50')}
              >
                {d.name}
                <span className="block font-mono text-[10px] text-slate-400">{d.source_field}</span>
              </button>
            ))}
          </nav>
        </Card>
        <Card>
          <CardHeader
            title={domain?.name ?? selected}
            description={<>{domain?.source_field}{domain?.multi_value && ' · aceita múltiplos códigos'}{domain?.description && <span className="mt-1 block">{domain.description}</span>}</>}
            actions={<Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing('new')}>Novo código</Button>}
          />
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-5 py-2.5">Código</th><th className="px-5 py-2.5">Descrição oficial</th><th className="px-5 py-2.5">Grupo</th><th className="px-5 py-2.5">Ordem</th><th className="px-5 py-2.5">Status</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => (
                  <tr key={i.id} className={i.active ? undefined : 'text-slate-400'}>
                    <td className="px-5 py-2.5 font-mono">{i.code}</td>
                    <td className="px-5 py-2.5">{i.description}</td>
                    <td className="px-5 py-2.5 text-xs">{i.group_label ?? '—'}</td>
                    <td className="px-5 py-2.5 tabular-nums">{i.sort_order}</td>
                    <td className="px-5 py-2.5">
                      <button type="button" onClick={() => toggle.mutate(i)} disabled={toggle.isPending} title="Ativar/desativar">
                        <Badge tone={i.active ? 'success' : 'neutral'}>{i.active ? 'Ativo' : 'Inativo'}</Badge>
                      </button>
                    </td>
                    <td className="px-5 py-2.5 text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon" aria-label="Editar" onClick={() => setEditing(i)}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label="Excluir" className="text-red-600 hover:bg-red-50" onClick={() => setToDelete(i)}><Trash2 className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length && <p className="px-5 py-8 text-center text-sm text-slate-500">Nenhum código cadastrado neste domínio.</p>}
          </div>
        </Card>
      </div>
      <LookupModal domain={domain} item={editing === 'new' ? null : editing} open={editing !== null} onClose={() => setEditing(null)} onSaved={() => { toast.success('Código salvo.'); setEditing(null); invalidate(); }} />
      <ConfirmDialog
        open={!!toDelete}
        title="Excluir código"
        description={<>Excluir o código <strong>{toDelete?.code} – {toDelete?.description}</strong>? Cadastros existentes com este código passarão a exibir apenas o número. Prefira <strong>desativar</strong> códigos que já foram utilizados.</>}
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

function LookupModal({ domain, item, open, onClose, onSaved }: { domain?: LookupDomain; item: LookupItem | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { register, handleSubmit, reset, formState } = useForm<Values>({ resolver: zodResolver(schema) });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setError(null);
      reset({ code: item ? String(item.code) : '', description: item?.description ?? '', group_label: item?.group_label ?? '', sort_order: String(item?.sort_order ?? 0), active: item?.active ?? true });
    }
  }, [open, item, reset]);

  const submit = handleSubmit(async (v) => {
    if (!domain) return;
    setError(null);
    try {
      await saveLookup(item?.id ?? null, { domain: domain.domain, code: Number(v.code), description: v.description.trim(), group_label: v.group_label?.trim() || null, sort_order: Number(v.sort_order), active: v.active });
      onSaved();
    } catch (e) {
      const msg = errorMessage(e);
      setError(/duplicad|23505|unique/i.test(msg) ? 'Este código já existe no domínio.' : msg);
    }
  });

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Editar código' : 'Novo código'} description={domain?.name}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={formState.isSubmitting} onClick={() => void submit()}>Salvar</Button></>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{error}</p>}
        <Field label="Código" htmlFor="lk-code" required error={formState.errors.code?.message} hint={item ? 'O código não pode ser alterado.' : undefined}>
          <Input id="lk-code" inputMode="numeric" readOnly={!!item} {...register('code')} />
        </Field>
        <Field label="Ordem de exibição" htmlFor="lk-order" required error={formState.errors.sort_order?.message}><Input id="lk-order" inputMode="numeric" {...register('sort_order')} /></Field>
        <Field label="Descrição oficial" htmlFor="lk-desc" required error={formState.errors.description?.message} className="sm:col-span-2"><Input id="lk-desc" {...register('description')} /></Field>
        <Field label="Grupo (opcional)" htmlFor="lk-group" className="sm:col-span-2"><Input id="lk-group" {...register('group_label')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-700" {...register('active')} /> Disponível para seleção</label>
      </form>
    </Modal>
  );
}

function MunicipiosSync() {
  const queryClient = useQueryClient();
  const count = useQuery({ queryKey: ['ibge', 'municipios-count'], queryFn: countMunicipios });
  const sync = useMutation({
    mutationFn: syncMunicipiosFromIbge,
    onSuccess: (n) => {
      toast.success(`${formatNumber(n)} municípios sincronizados com o IBGE.`);
      void queryClient.invalidateQueries({ queryKey: ['ibge'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card className="mb-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-50 text-brand-700"><MapPinned className="h-5 w-5" /></div>
        <div>
          <p className="text-sm font-medium text-slate-900">Municípios (códigos IBGE)</p>
          <p className="text-xs text-slate-500">
            {count.isLoading ? 'Verificando…' : `${formatNumber(count.data)} municípios na base local. `}
            A sincronização usa a API pública do IBGE e permite validar os códigos e exibir nomes nos relatórios.
          </p>
        </div>
      </div>
      <Button variant="secondary" icon={sync.isPending ? undefined : <RefreshCw className="h-4 w-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>Sincronizar com o IBGE</Button>
    </Card>
  );
}

