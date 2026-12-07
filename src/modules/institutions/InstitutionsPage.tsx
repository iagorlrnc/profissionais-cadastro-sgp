import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field } from '@/components/ui/Field';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState } from '@/components/ui/States';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { deleteInstitution, fetchInstitutions, saveInstitution } from '@/services/institutions';
import { useAuth } from '@/hooks/useAuth';
import { useDebounce } from '@/hooks/useDebounce';
import type { InstitutionOverview } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatNumber } from '@/utils/format';

const schema = z.object({
  co_entidade: z.string().regex(/^\d{8}$/, 'O código INEP deve conter 8 dígitos.'),
  nome: z.string().trim().min(2, 'Informe o nome da instituição.').max(255),
  tipo: z.enum(['escola', 'rede']),
  co_municipio: z.string().refine((v) => !v || /^\d{7}$/.test(v), 'Código IBGE do município com 7 dígitos.'),
  active: z.boolean(),
});
type Values = z.infer<typeof schema>;

export default function InstitutionsPage() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<InstitutionOverview | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<InstitutionOverview | null>(null);
  const debounced = useDebounce(search);

  const query = useQuery({
    queryKey: ['institutions', 'list', debounced, page],
    queryFn: () => fetchInstitutions({ search: debounced, page, pageSize: 20 }),
    placeholderData: keepPreviousData,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['institutions'] });
  const remove = useMutation({
    mutationFn: (id: string) => deleteInstitution(id),
    onSuccess: () => { toast.success('Instituição excluída.'); setToDelete(null); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<InstitutionOverview>[] = [
    { key: 'inep', header: 'Código INEP', render: (r) => <span className="font-mono text-xs">{r.co_entidade}</span> },
    {
      key: 'nome', header: 'Instituição',
      render: (r) => r.nome ? <span className="font-medium text-slate-900">{r.nome}</span> : <span className="text-amber-700">Nome não informado</span>,
    },
    { key: 'tipo', header: 'Tipo', render: (r) => (r.tipo === 'rede' ? 'Rede de ensino' : 'Escola') },
    { key: 'mun', header: 'Município', render: (r) => r.municipio_nome ?? (r.co_municipio ? String(r.co_municipio) : '—') },
    { key: 'vin', header: 'Vínculos (ativos)', render: (r) => `${formatNumber(r.total_vinculos)} (${formatNumber(r.vinculos_ativos)})` },
    { key: 'st', header: 'Status', render: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Ativa' : 'Inativa'}</Badge> },
    {
      key: 'acoes', header: '', className: 'text-right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" aria-label="Editar" title="Editar" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>
          {isAdmin && <Button variant="ghost" size="icon" aria-label="Excluir" title="Excluir" className="text-red-600 hover:bg-red-50" onClick={() => setToDelete(r)}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Instituições / Lotações"
        description="Instituições identificadas pelo código INEP. Códigos informados em cadastros são registrados automaticamente e podem ser nomeados aqui."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>Nova instituição</Button>}
      />
      <Card className="mb-4 p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Nome ou código INEP" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
      </Card>
      <Card>
        <DataTable
          columns={columns}
          rows={query.data?.rows}
          rowKey={(r) => r.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => query.refetch()}
          empty={<EmptyState icon={<Building2 className="h-5 w-5" />} title="Nenhuma instituição encontrada" />}
          footer={query.data && query.data.total > 0 ? <Pagination page={page} pageSize={20} total={query.data.total} onPageChange={setPage} /> : null}
        />
      </Card>
      <InstitutionModal
        institution={editing === 'new' ? null : editing}
        open={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={() => { toast.success('Instituição salva.'); setEditing(null); invalidate(); }}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Excluir instituição"
        description={`Excluir a instituição ${toDelete?.nome ?? toDelete?.co_entidade}? Instituições com vínculos não podem ser excluídas — nesse caso, desative-a.`}
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

function InstitutionModal({ institution, open, onClose, onSaved }: { institution: InstitutionOverview | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { register, handleSubmit, reset, formState } = useForm<Values>({ resolver: zodResolver(schema) });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    reset({
      co_entidade: institution?.co_entidade ?? '',
      nome: institution?.nome ?? '',
      tipo: institution?.tipo ?? 'escola',
      co_municipio: institution?.co_municipio ? String(institution.co_municipio) : '',
      active: institution?.active ?? true,
    });
  }, [open, institution, reset]);

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await saveInstitution(institution?.id ?? null, { co_entidade: v.co_entidade, nome: v.nome.trim(), tipo: v.tipo, co_municipio: v.co_municipio ? Number(v.co_municipio) : null, active: v.active });
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={institution ? 'Editar instituição' : 'Nova instituição'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={formState.isSubmitting} onClick={() => void submit()}>Salvar</Button></>}
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2" role="alert">{error}</p>}
        <Field label="Código INEP" htmlFor="inst-inep" required error={formState.errors.co_entidade?.message} hint="Use 99999999 para a rede de ensino">
          <Input id="inst-inep" inputMode="numeric" maxLength={8} readOnly={!!institution && institution.total_vinculos > 0} {...register('co_entidade')} />
        </Field>
        <Field label="Tipo" htmlFor="inst-tipo" required>
          <Select id="inst-tipo" {...register('tipo')}>
            <option value="escola">Escola</option>
            <option value="rede">Rede de ensino</option>
          </Select>
        </Field>
        <Field label="Nome" htmlFor="inst-nome" required error={formState.errors.nome?.message} className="sm:col-span-2">
          <Input id="inst-nome" maxLength={255} {...register('nome')} />
        </Field>
        <Field label="Código IBGE do município" htmlFor="inst-mun" error={formState.errors.co_municipio?.message}>
          <Input id="inst-mun" inputMode="numeric" maxLength={7} {...register('co_municipio')} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-brand-700" {...register('active')} /> Instituição ativa
        </label>
      </form>
    </Modal>
  );
}
