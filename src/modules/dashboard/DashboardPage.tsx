import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarPlus, Eye, Link2, UserCheck, UserMinus, Users, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { Button } from '@/components/ui/Button';
import { Badge, situacaoTone } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/States';
import { ChartCard } from '@/components/charts/ChartCard';
import { DonutChart, HBarChart, TrendChart, VBarChart } from '@/components/charts/Charts';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { FiltersBar, cleanFilters } from '@/components/filters/FiltersBar';
import { fetchStats } from '@/services/stats';
import { listProfessionals } from '@/services/professionals';
import type { ProfessionalFilters, ProfessionalOverview } from '@/types';
import { hideCpf } from '@/utils/masks';
import { formatDate, formatMonth } from '@/utils/format';
import { useAuth } from '@/hooks/useAuth';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { isSuperadmin } = useAuth();
  const [filters, setFilters] = useState<ProfessionalFilters>({});
  const clean = useMemo(() => cleanFilters(filters), [filters]);

  const stats = useQuery({ queryKey: ['stats', clean], queryFn: () => fetchStats(clean) });
  const recent = useQuery({
    queryKey: ['professionals', 'recent', clean],
    queryFn: () => listProfessionals({ filters: clean, sort: { column: 'created_at', ascending: false }, page: 1, pageSize: 8 }),
    enabled: !isSuperadmin, // superadmin não vê nomes de profissionais
  });

  const s = stats.data;
  const loading = stats.isLoading;
  const inactive = s ? s.totals.profissionais - s.totals.ativos : undefined;
  const months = useMemo(() => (s?.por_mes ?? []).map((m) => ({ label: formatMonth(m.month), total: m.total })), [s]);

  const columns: Column<ProfessionalOverview>[] = [
    { key: 'nome', header: 'Profissional', render: (r) => <span className="font-medium text-slate-900">{r.profissional_nome}</span> },
    { key: 'cpf', header: 'CPF', render: (r) => <span className="font-mono text-xs">{hideCpf(r.profissional_cpf)}</span> },
    { key: 'mun', header: 'Município', render: (r) => r.municipio_nome },
    { key: 'form', header: 'Formação acadêmica', className: 'max-w-56', render: (r) => <span className="line-clamp-1">{r.formacao ?? '—'}</span> },
    { key: 'sit', header: 'Situação do vínculo', render: (r) => r.situacao_vinculo ? <Badge tone={situacaoTone(r.situacao_vinculo_profissional_rede)}>{r.situacao_vinculo}</Badge> : <span className="text-slate-400">Sem vínculo</span> },
    { key: 'data', header: 'Cadastro', render: (r) => formatDate(r.created_at) },
    {
      key: 'acao',
      header: '',
      className: 'text-right',
      render: (r) => (
        <Button variant="ghost" size="sm" icon={<Eye className="h-3.5 w-3.5" />} onClick={(e) => { e.stopPropagation(); navigate(`/profissionais/${r.id}`); }}>
          Detalhes
        </Button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={isSuperadmin ? 'Indicadores de todas as redes de ensino, calculados em tempo real.' : 'Indicadores da rede calculados em tempo real a partir dos cadastros.'}
        actions={isSuperadmin ? <Link to="/redes"><Button variant="secondary">Redes de ensino</Button></Link> : <Link to="/profissionais/novo"><Button icon={<UserPlus className="h-4 w-4" />}>Cadastrar profissional</Button></Link>}
      />

      <Card className="mb-6 p-4">
        <FiltersBar value={filters} onChange={setFilters} fields={isSuperadmin ? ['rede', 'period', 'municipio', 'situacao'] : ['period', 'municipio', 'entidade', 'situacao']} />
      </Card>

      {stats.isError ? (
        <Card><ErrorState error={stats.error} onRetry={() => stats.refetch()} /></Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <StatCard label="Profissionais cadastrados" value={s?.totals.profissionais} loading={loading} icon={<Users className="h-5 w-5" />} />
            <StatCard label="Profissionais ativos" value={s?.totals.ativos} loading={loading} icon={<UserCheck className="h-5 w-5" />} hint="Com ao menos um vínculo ativo" />
            <StatCard label="Profissionais inativos" value={inactive} loading={loading} icon={<UserMinus className="h-5 w-5" />} hint="Sem vínculo ativo" />
            <StatCard label="Vínculos registrados" value={s?.totals.vinculos} loading={loading} icon={<Link2 className="h-5 w-5" />} />
            <StatCard label="Instituições cadastradas" value={s?.totals.instituicoes} loading={loading} icon={<Building2 className="h-5 w-5" />} hint="Instituições ativas" />
            <StatCard label="Cadastros no mês" value={s?.totals.cadastros_mes} loading={loading} icon={<CalendarPlus className="h-5 w-5" />} />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
            {isSuperadmin && (
              <ChartCard title="Profissionais por rede de ensino" className="lg:col-span-2 xl:col-span-3" loading={loading} empty={!s?.por_rede?.length}>
                <HBarChart data={s?.por_rede ?? []} />
              </ChartCard>
            )}
            <ChartCard title="Profissionais por sexo" loading={loading} empty={!s?.por_sexo.length}>
              <DonutChart data={s?.por_sexo ?? []} />
            </ChartCard>
            <ChartCard title="Profissionais por tipo de vínculo" loading={loading} empty={!s?.por_tipo_vinculo.length}>
              <DonutChart data={s?.por_tipo_vinculo ?? []} />
            </ChartCard>
            <ChartCard title="Profissionais por situação do vínculo" loading={loading} empty={!s?.por_situacao.length}>
              <VBarChart data={s?.por_situacao ?? []} />
            </ChartCard>
            <ChartCard title="Profissionais por raça/cor" loading={loading} empty={!s?.por_raca_cor.length}>
              <VBarChart data={s?.por_raca_cor ?? []} color="#3f8f8a" />
            </ChartCard>
            <ChartCard title="Profissionais por nível de escolaridade" className="xl:col-span-2" loading={loading} empty={!s?.por_escolaridade.length}>
              <HBarChart data={s?.por_escolaridade ?? []} />
            </ChartCard>
            <ChartCard title="Cadastros ao longo do tempo" description="Novos cadastros por mês" className="lg:col-span-2 xl:col-span-2" loading={loading} empty={!months.some((m) => m.total > 0)}>
              <TrendChart data={months} />
            </ChartCard>
            <ChartCard title="Profissionais por município" description="Município de residência (15 maiores)" loading={loading} empty={!s?.por_municipio.length}>
              <HBarChart data={s?.por_municipio ?? []} color="#c2873a" />
            </ChartCard>
          </div>
        </>
      )}

      {!isSuperadmin && <Card className="mt-6">
        <CardHeader
          title="Cadastros recentes"
          description="Últimos profissionais cadastrados de acordo com os filtros"
          actions={<Link to="/profissionais" className="text-xs font-medium text-brand-700 hover:underline">Ver todos</Link>}
        />
        <DataTable
          columns={columns}
          rows={recent.data?.rows}
          rowKey={(r) => r.id}
          loading={recent.isLoading}
          error={recent.error}
          onRetry={() => recent.refetch()}
          onRowClick={(r) => navigate(`/profissionais/${r.id}`)}
        />
      </Card>}
    </div>
  );
}
