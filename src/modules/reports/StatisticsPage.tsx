import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/States';
import { ChartCard } from '@/components/charts/ChartCard';
import { DonutChart, HBarChart, TrendChart, VBarChart } from '@/components/charts/Charts';
import { FiltersBar, cleanFilters } from '@/components/filters/FiltersBar';
import { fetchStats } from '@/services/stats';
import type { ProfessionalFilters } from '@/types';
import { formatMonth } from '@/utils/format';
import { useAuth } from '@/hooks/useAuth';

export default function StatisticsPage() {
  const { isSuperadmin } = useAuth();
  const [filters, setFilters] = useState<ProfessionalFilters>({});
  const clean = useMemo(() => cleanFilters(filters), [filters]);
  const q = useQuery({ queryKey: ['stats', clean], queryFn: () => fetchStats(clean) });
  const s = q.data;
  const l = q.isLoading;
  const months = useMemo(() => (s?.por_mes ?? []).map((m) => ({ label: formatMonth(m.month), total: m.total })), [s]);

  return (
    <div>
      <PageHeader title="Estatísticas" description="Perfil dos profissionais e dos vínculos com a rede, com base nos domínios oficiais." />
      <Card className="mb-6 p-4">
        <FiltersBar value={filters} onChange={setFilters} columns={7} fields={isSuperadmin ? ['rede', 'period', 'municipio', 'dependencia', 'situacao', 'tipo_vinculo'] : ['period', 'municipio', 'dependencia', 'entidade', 'situacao', 'tipo_vinculo']} />
      </Card>
      {q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartCard title="Faixa etária" loading={l} empty={!s?.por_faixa_etaria.length}><VBarChart data={s?.por_faixa_etaria ?? []} /></ChartCard>
          <ChartCard title="Gênero" loading={l} empty={!s?.por_genero.length}><DonutChart data={s?.por_genero ?? []} /></ChartCard>
          <ChartCard title="Função exercida" description="Profissionais por função nos vínculos" loading={l} empty={!s?.por_funcao.length} height={340}><HBarChart data={s?.por_funcao ?? []} /></ChartCard>
          {!isSuperadmin && <ChartCard title="Instituições de lotação" description="15 maiores" loading={l} empty={!s?.por_instituicao.length} height={340}><HBarChart data={s?.por_instituicao ?? []} color="#3f8f8a" /></ChartCard>}
          <ChartCard title="Tipo de formação acadêmica" loading={l} empty={!s?.por_tipo_formacao.length}><HBarChart data={s?.por_tipo_formacao ?? []} color="#7a5ca8" /></ChartCard>
          <ChartCard title="Área de conhecimento" loading={l} empty={!s?.por_area_conhecimento.length}><HBarChart data={s?.por_area_conhecimento ?? []} color="#c2873a" /></ChartCard>
          <ChartCard title="Deficiência, TEA ou AH/SD" description="Ocorrências (um profissional pode ter mais de uma)" loading={l} empty={!s?.por_deficiencia.length}><HBarChart data={s?.por_deficiencia ?? []} color="#b4524a" /></ChartCard>
          <ChartCard title="Localização geográfica da residência" loading={l} empty={!s?.por_localizacao.length}><DonutChart data={s?.por_localizacao ?? []} /></ChartCard>
          <ChartCard title="Cadastros por mês" className="lg:col-span-2" loading={l} empty={!months.some((m) => m.total)}><TrendChart data={months} /></ChartCard>
        </div>
      )}
    </div>
  );
}
