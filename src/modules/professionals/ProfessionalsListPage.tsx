import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileSpreadsheet, Pencil, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, situacaoTone } from '@/components/ui/Badge';
import { Pagination } from '@/components/ui/Pagination';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/States';
import { DataTable, type Column, type SortState } from '@/components/tables/DataTable';
import { FiltersBar, cleanFilters } from '@/components/filters/FiltersBar';
import { deleteProfessional, listProfessionals } from '@/services/professionals';
import { exportProfessionals, type ExportFormat } from '@/services/exports';
import { useAuth } from '@/hooks/useAuth';
import { useDebounce } from '@/hooks/useDebounce';
import type { ProfessionalFilters, ProfessionalOverview } from '@/types';
import { hideCpf } from '@/utils/masks';
import { displayPhone, formatDate, formatNumber } from '@/utils/format';
import { errorMessage } from '@/utils/errors';

export default function ProfessionalsListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAdmin, isSuperadmin } = useAuth();
  const [filters, setFilters] = useState<ProfessionalFilters>({});
  const [sort, setSort] = useState<SortState>({ column: 'profissional_nome', ascending: true });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [toDelete, setToDelete] = useState<ProfessionalOverview | null>(null);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const debouncedSearch = useDebounce(filters.search ?? '');
  const clean = useMemo(() => cleanFilters({ ...filters, search: debouncedSearch }), [filters, debouncedSearch]);

  const query = useQuery({
    queryKey: ['professionals', 'list', clean, sort, page, pageSize],
    queryFn: () => listProfessionals({ filters: clean, sort, page, pageSize }),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteProfessional(id),
    onSuccess: () => {
      toast.success('Cadastro excluído.');
      setToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ['professionals'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const runExport = async (format: ExportFormat) => {
    setExporting(format);
    try {
      const n = await exportProfessionals(clean, format, 'profissionais_filtrados');
      toast.success(`${formatNumber(n)} linha(s) exportada(s).`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(null);
    }
  };

  const columns: Column<ProfessionalOverview>[] = [
    {
      key: 'nome', header: 'Nome completo', sortKey: 'profissional_nome',
      render: (r) => (
        <div className="min-w-48">
          <p className="font-medium text-slate-900">{r.profissional_nome}</p>
          {r.profissional_nome_social && <p className="text-xs text-slate-500">Nome social: {r.profissional_nome_social}</p>}
          <p className="font-mono text-[11px] text-slate-400">Protocolo {r.protocolo}</p>
        </div>
      ),
    },
    ...(isSuperadmin ? [{ key: 'rede', header: 'Rede', render: (r: ProfessionalOverview) => <Badge tone="brand">{r.rede_sigla.toUpperCase()}</Badge> }] : []),
    { key: 'cpf', header: 'CPF', sortKey: 'profissional_cpf', render: (r) => <span className="whitespace-nowrap font-mono text-xs">{hideCpf(r.profissional_cpf)}</span> },
    { key: 'tel', header: 'Telefone', render: (r) => <span className="whitespace-nowrap">{displayPhone(r.profissional_telefone)}</span> },
    { key: 'email', header: 'E-mail', render: (r) => <span className="block max-w-48 truncate" title={r.profissional_e_mail ?? ''}>{r.profissional_e_mail ?? '—'}</span> },
    { key: 'mun', header: 'Município', sortKey: 'municipio_nome', render: (r) => r.municipio_nome },
    { key: 'esc', header: 'Escolaridade', sortKey: 'co_nivel_escolaridade', render: (r) => <span className="block max-w-44 truncate" title={r.escolaridade ?? ''}>{r.escolaridade ?? '—'}</span> },
    { key: 'tipo', header: 'Tipo de vínculo', sortKey: 'tipo_vinculo', render: (r) => r.tipo_vinculo ?? '—' },
    {
      key: 'sit', header: 'Situação', sortKey: 'situacao_vinculo',
      render: (r) => r.situacao_vinculo ? (
        <span className="flex items-center gap-1">
          <Badge tone={situacaoTone(r.situacao_vinculo_profissional_rede)}>{r.situacao_vinculo}</Badge>
          {r.total_vinculos > 1 && <span className="text-xs text-slate-400" title="Total de vínculos">+{r.total_vinculos - 1}</span>}
        </span>
      ) : <span className="text-xs text-slate-400">Sem vínculo</span>,
    },
    { key: 'data', header: 'Cadastro', sortKey: 'created_at', render: (r) => <span className="whitespace-nowrap">{formatDate(r.created_at)}</span> },
    {
      key: 'acoes', header: 'Ações', className: 'text-right',
      render: (r) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" title="Visualizar" aria-label="Visualizar" onClick={() => navigate(`/profissionais/${r.id}`)}><Eye className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" title="Editar" aria-label="Editar" onClick={() => navigate(`/profissionais/${r.id}/editar`)}><Pencil className="h-4 w-4" /></Button>
          {isAdmin && (
            <Button variant="ghost" size="icon" title="Excluir" aria-label="Excluir" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setToDelete(r)}><Trash2 className="h-4 w-4" /></Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Profissionais"
        description="Consulte, filtre e gerencie os profissionais cadastrados."
        actions={
          <>
            <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} loading={exporting === 'xlsx'} disabled={!!exporting || !query.data?.total} onClick={() => runExport('xlsx')}>Exportar XLSX</Button>
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={exporting === 'csv'} disabled={!!exporting || !query.data?.total} onClick={() => runExport('csv')}>CSV</Button>
            {!isSuperadmin && <Link to="/profissionais/novo"><Button icon={<UserPlus className="h-4 w-4" />}>Cadastrar</Button></Link>}
          </>
        }
      />
      <Card className="mb-4 p-4">
        <FiltersBar
          value={filters}
          onChange={(v) => { setFilters(v); setPage(1); }}
          fields={isSuperadmin ? ['rede', 'search', 'municipio', 'dependencia', 'escolaridade', 'situacao', 'tipo_vinculo'] : ['municipio', 'dependencia', 'entidade', 'escolaridade', 'situacao', 'tipo_vinculo', 'search']}
        />
      </Card>
      <Card>
        <DataTable
          columns={columns}
          rows={query.data?.rows}
          rowKey={(r) => r.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => query.refetch()}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1); }}
          onRowClick={(r) => navigate(`/profissionais/${r.id}`)}
          empty={
            <EmptyState
              title={Object.keys(clean).length ? 'Nenhum profissional corresponde aos filtros' : 'Nenhum profissional cadastrado'}
              description={Object.keys(clean).length ? 'Ajuste ou limpe os filtros para ver mais resultados.' : 'Os cadastros feitos pelo formulário público, pelo painel ou por importação aparecerão aqui.'}
            />
          }
          footer={query.data && query.data.total > 0 ? (
            <Pagination page={page} pageSize={pageSize} total={query.data.total} onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} />
          ) : null}
        />
      </Card>

      <ConfirmDialog
        open={!!toDelete}
        title="Excluir cadastro"
        description={<>Deseja excluir o cadastro de <strong>{toDelete?.profissional_nome}</strong>? Todos os vínculos do profissional também serão excluídos. A operação ficará registrada no histórico e não poderá ser desfeita.</>}
        confirmLabel="Excluir definitivamente"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}
