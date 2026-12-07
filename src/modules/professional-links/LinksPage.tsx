import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Search } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, situacaoTone } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { DataTable, type Column, type SortState } from '@/components/tables/DataTable';
import { LinkFormModal } from '@/components/forms/LinkFormModal';
import { useInstitutionOptions } from '@/components/filters/FiltersBar';
import { listLinks } from '@/services/professionals';
import { useLookups } from '@/hooks/useLookups';
import { useDebounce } from '@/hooks/useDebounce';
import type { LinkOverview } from '@/types';
import { hideCpf } from '@/utils/masks';
import { formatDate } from '@/utils/format';

export default function LinksPage() {
  const queryClient = useQueryClient();
  const { options } = useLookups();
  const institutions = useInstitutionOptions();
  const [search, setSearch] = useState('');
  const [entidade, setEntidade] = useState('');
  const [situacao, setSituacao] = useState('');
  const [funcao, setFuncao] = useState('');
  const [sort, setSort] = useState<SortState>({ column: 'profissional_nome', ascending: true });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState<LinkOverview | null>(null);
  const debounced = useDebounce(search);

  const params = useMemo(() => ({ search: debounced, entidade, situacao, funcao, sort, page, pageSize }), [debounced, entidade, situacao, funcao, sort, page, pageSize]);
  const query = useQuery({ queryKey: ['links', 'list', params], queryFn: () => listLinks(params), placeholderData: keepPreviousData });

  const reset = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setPage(1); };

  const columns: Column<LinkOverview>[] = [
    {
      key: 'prof', header: 'Profissional', sortKey: 'profissional_nome',
      render: (r) => (
        <div>
          <Link to={`/admin/profissionais/${r.professional_id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{r.profissional_nome}</Link>
          <p className="font-mono text-xs text-slate-500">{hideCpf(r.profissional_cpf)} · {r.protocolo}</p>
        </div>
      ),
    },
    {
      key: 'inst', header: 'Instituição de lotação', sortKey: 'co_entidade',
      render: (r) => (
        <div className="max-w-60">
          <p className="truncate" title={r.instituicao_nome ?? ''}>{r.instituicao_nome ?? '—'}</p>
          <p className="text-xs text-slate-500">INEP {r.co_entidade}</p>
        </div>
      ),
    },
    { key: 'funcao', header: 'Função', sortKey: 'co_funcao', render: (r) => <span className="block max-w-52 truncate" title={r.funcao ?? ''}>{r.funcao ?? r.co_funcao}</span> },
    { key: 'tipo', header: 'Tipo de vínculo', sortKey: 'co_tipo_vinculo', render: (r) => r.tipo_vinculo ?? r.co_tipo_vinculo },
    { key: 'ch', header: 'Carga horária', sortKey: 'carga_horaria_semanal', render: (r) => (r.carga_horaria_semanal ? `${r.carga_horaria_semanal} h` : '—') },
    { key: 'ini', header: 'Início', sortKey: 'data_inicio_vinculo_profissional_rede', render: (r) => formatDate(r.data_inicio_vinculo_profissional_rede) },
    { key: 'fim', header: 'Fim', sortKey: 'data_fim_vinculo_profissional_rede', render: (r) => formatDate(r.data_fim_vinculo_profissional_rede) },
    { key: 'sit', header: 'Situação', sortKey: 'situacao_vinculo_profissional_rede', render: (r) => <Badge tone={situacaoTone(r.situacao_vinculo_profissional_rede)}>{r.situacao_vinculo ?? r.situacao_vinculo_profissional_rede}</Badge> },
    { key: 'acao', header: '', className: 'text-right', render: (r) => <Button variant="ghost" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(r)}>Editar</Button> },
  ];

  return (
    <div>
      <PageHeader title="Vínculos profissionais" description="Vínculos dos profissionais com a rede e as instituições de ensino. Vínculos ativos possuem situação “Ativo”." />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="lg:col-span-2">
          <span className="mb-1 block text-xs font-medium text-slate-500">Pesquisar profissional</span>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Nome, CPF ou protocolo" value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
          </div>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Instituição</span>
          <Select value={entidade} onChange={(e) => reset(setEntidade)(e.target.value)}>
            <option value="">Todas</option>
            {institutions.data?.map((i) => <option key={i.id} value={i.co_entidade}>{i.nome ? `${i.nome} — ` : ''}{i.co_entidade}</option>)}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Situação</span>
          <Select value={situacao} onChange={(e) => reset(setSituacao)(e.target.value)}>
            <option value="">Todas</option>
            {options('situacao_vinculo').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Função</span>
          <Select value={funcao} onChange={(e) => reset(setFuncao)(e.target.value)}>
            <option value="">Todas</option>
            {options('funcao').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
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
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1); }}
          footer={query.data && query.data.total > 0 ? <Pagination page={page} pageSize={pageSize} total={query.data.total} onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} /> : null}
        />
      </Card>
      {editing && (
        <LinkFormModal
          open
          professionalId={editing.professional_id}
          professionalName={editing.profissional_nome}
          link={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast.success('Vínculo atualizado.');
            setEditing(null);
            void queryClient.invalidateQueries({ queryKey: ['links'] });
            void queryClient.invalidateQueries({ queryKey: ['professionals'] });
            void queryClient.invalidateQueries({ queryKey: ['stats'] });
          }}
        />
      )}
    </div>
  );
}
