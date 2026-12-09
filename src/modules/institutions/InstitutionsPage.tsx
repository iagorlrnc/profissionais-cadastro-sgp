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
import { useNetworkMunicipios } from '@/hooks/useNetworkMunicipios';
import { DEPENDENCIA_LABEL, type DependenciaAdministrativa, type InstitutionOverview } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatNumber } from '@/utils/format';

const schema = z.object({
  co_entidade: z.string().regex(/^\d{8}$/, 'O código INEP deve conter 8 dígitos.'),
  nome: z.string().trim().min(2, 'Informe o nome da instituição.').max(255),
  dependencia_administrativa: z.enum(['estadual', 'municipal'], { message: 'Selecione a dependência administrativa.' }),
  co_municipio: z.string().regex(/^\d{7}$/, 'Informe o município (código IBGE com 7 dígitos).'),
  active: z.boolean(),
});
type Values = z.infer<typeof schema>;

export default function InstitutionsPage() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [municipio, setMunicipio] = useState('');
  const [dependencia, setDependencia] = useState<DependenciaAdministrativa | 'nao_informada' | ''>('');
  const mun = useNetworkMunicipios();
  const [editing, setEditing] = useState<InstitutionOverview | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<InstitutionOverview | null>(null);
  const debounced = useDebounce(search);

  const query = useQuery({
    queryKey: ['institutions', 'list', debounced, municipio, dependencia, page],
    queryFn: () => fetchInstitutions({ search: debounced, municipio, dependencia, page, pageSize: 20 }),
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
    {
      key: 'dep', header: 'Dependência administrativa',
      render: (r) => r.dependencia_administrativa ? DEPENDENCIA_LABEL[r.dependencia_administrativa] : <span className="text-amber-700">Não informada</span>,
    },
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
        description="Instituições identificadas pelo código INEP. Códigos informados em cadastros são registrados automaticamente; complete os dados aqui ou importe a planilha de instituições."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>Nova instituição</Button>}
      />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-slate-500">Pesquisar</span>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Nome ou código INEP" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </div>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Município</span>
          <Select value={municipio} disabled={mun.isLoading || mun.isError} onChange={(e) => { setMunicipio(e.target.value); setPage(1); }}>
            <option value="">{mun.isLoading ? 'Carregando…' : mun.isError ? 'Erro ao carregar' : 'Todos'}</option>
            {mun.municipios.map((m) => <option key={m.code} value={String(m.code)}>{m.nome}</option>)}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Dependência administrativa</span>
          <Select value={dependencia} onChange={(e) => { setDependencia(e.target.value as typeof dependencia); setPage(1); }}>
            <option value="">Todas</option>
            <option value="estadual">Estadual</option>
            <option value="municipal">Municipal</option>
            <option value="nao_informada">Não informada</option>
          </Select>
        </label>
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
  const mun = useNetworkMunicipios(open);
  const knownMunicipio = !!institution?.co_municipio && mun.municipios.some((m) => m.code === institution.co_municipio);
  // Sem a tabela de municípios sincronizada (ou com código fora dela), o código IBGE é digitado
  const useMunSelect = mun.municipios.length > 0 && (!institution?.co_municipio || knownMunicipio);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    reset({
      co_entidade: institution?.co_entidade ?? '',
      nome: institution?.nome ?? '',
      dependencia_administrativa: (institution?.dependencia_administrativa ?? '') as DependenciaAdministrativa,
      co_municipio: institution?.co_municipio ? String(institution.co_municipio) : '',
      active: institution?.active ?? true,
    });
  }, [open, institution, reset, useMunSelect]);

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await saveInstitution(institution?.id ?? null, { co_entidade: v.co_entidade, nome: v.nome.trim(), dependencia_administrativa: v.dependencia_administrativa, co_municipio: Number(v.co_municipio), active: v.active });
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
        <Field label="Código INEP" htmlFor="inst-inep" required error={formState.errors.co_entidade?.message}>
          <Input id="inst-inep" inputMode="numeric" maxLength={8} readOnly={!!institution && institution.total_vinculos > 0} {...register('co_entidade')} />
        </Field>
        <Field label="Dependência administrativa" htmlFor="inst-dep" required error={formState.errors.dependencia_administrativa?.message}>
          <Select id="inst-dep" {...register('dependencia_administrativa')}>
            <option value="">Selecione</option>
            <option value="estadual">Estadual</option>
            <option value="municipal">Municipal</option>
          </Select>
        </Field>
        <Field label="Nome" htmlFor="inst-nome" required error={formState.errors.nome?.message} className="sm:col-span-2">
          <Input id="inst-nome" maxLength={255} {...register('nome')} />
        </Field>
        <Field label="Município" htmlFor="inst-mun" required error={formState.errors.co_municipio?.message} hint={useMunSelect ? undefined : 'Código IBGE com 7 dígitos'}>
          {useMunSelect ? (
            <Select id="inst-mun" {...register('co_municipio')}>
              <option value="">Selecione</option>
              {mun.municipios.map((m) => <option key={m.code} value={String(m.code)}>{m.nome}</option>)}
            </Select>
          ) : (
            <Input id="inst-mun" inputMode="numeric" maxLength={7} {...register('co_municipio')} />
          )}
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-brand-700" {...register('active')} /> Instituição ativa
        </label>
      </form>
    </Modal>
  );
}
