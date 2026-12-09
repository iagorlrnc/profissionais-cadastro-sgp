import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { FiltersBar, cleanFilters } from '@/components/filters/FiltersBar';
import { fetchStats } from '@/services/stats';
import type { ProfessionalFilters, ProfessionalStats, StatItem } from '@/types';
import { downloadBlob, timestamp } from '@/utils/spreadsheet';
import { formatNumber } from '@/utils/format';
import { useAuth } from '@/hooks/useAuth';

type ReportKey = Exclude<keyof ProfessionalStats, 'totals' | 'por_mes'>;

const REPORTS: { key: ReportKey; title: string; unit: string }[] = [
  { key: 'por_instituicao', title: 'Profissionais por instituição de lotação (15 maiores)', unit: 'profissionais com vínculo' },
  { key: 'por_funcao', title: 'Profissionais por função exercida', unit: 'profissionais com vínculo' },
  { key: 'por_tipo_vinculo', title: 'Profissionais por tipo de vínculo', unit: 'profissionais com vínculo' },
  { key: 'por_situacao', title: 'Profissionais por situação do vínculo', unit: 'profissionais com vínculo' },
  { key: 'por_municipio', title: 'Profissionais por município de residência (15 maiores)', unit: 'profissionais' },
  { key: 'por_escolaridade', title: 'Profissionais por nível de escolaridade', unit: 'profissionais' },
  { key: 'por_tipo_formacao', title: 'Profissionais por tipo de formação acadêmica', unit: 'profissionais' },
  { key: 'por_area_conhecimento', title: 'Profissionais por área de conhecimento', unit: 'profissionais' },
  { key: 'por_sexo', title: 'Profissionais por sexo', unit: 'profissionais' },
  { key: 'por_genero', title: 'Profissionais por gênero', unit: 'profissionais' },
  { key: 'por_raca_cor', title: 'Profissionais por raça/cor', unit: 'profissionais' },
  { key: 'por_faixa_etaria', title: 'Profissionais por faixa etária', unit: 'profissionais' },
  { key: 'por_deficiencia', title: 'Deficiência, TEA ou AH/SD (ocorrências)', unit: 'ocorrências' },
  { key: 'por_localizacao', title: 'Profissionais por localização geográfica', unit: 'profissionais' },
];

export default function ReportsPage() {
  const { isSuperadmin } = useAuth();
  // Superadmin: sem consolidação por instituição (somente indicadores sem identificação)
  const reports = isSuperadmin ? REPORTS.filter((r) => r.key !== 'por_instituicao') : REPORTS;
  const [filters, setFilters] = useState<ProfessionalFilters>({});
  const [report, setReport] = useState<ReportKey>(reports[0].key);
  const clean = useMemo(() => cleanFilters(filters), [filters]);
  const stats = useQuery({ queryKey: ['stats', clean], queryFn: () => fetchStats(clean) });
  const meta = reports.find((r) => r.key === report) ?? reports[0];
  const items: StatItem[] = stats.data?.[report] ?? [];
  const sum = items.reduce((a, i) => a + i.total, 0);

  const exportCsv = () => {
    const lines = ['Código;Descrição;Total;Percentual'];
    for (const i of items) lines.push(`${i.code ?? ''};"${String(i.label).replace(/"/g, '""')}";${i.total};${sum ? ((i.total / sum) * 100).toFixed(1).replace('.', ',') : '0'}`);
    downloadBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `relatorio_${report}_${timestamp()}.csv`);
  };

  return (
    <div>
      <PageHeader
        title="Relatórios gerais"
        description="Consolidações por domínio oficial, calculadas a partir dos cadastros."
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()} disabled={!items.length}>Imprimir</Button>
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={!items.length}>Exportar CSV</Button>
          </>
        }
      />
      <Card className="mb-4 p-4 print:hidden">
        <label className="mb-4 block max-w-xl">
          <span className="mb-1 block text-xs font-medium text-slate-500">Relatório</span>
          <Select value={report} onChange={(e) => setReport(e.target.value as ReportKey)}>
            {reports.map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}
          </Select>
        </label>
        <FiltersBar value={filters} onChange={setFilters} columns={7} fields={isSuperadmin ? ['rede', 'period', 'municipio', 'dependencia', 'situacao', 'tipo_vinculo'] : ['period', 'municipio', 'dependencia', 'entidade', 'situacao', 'tipo_vinculo']} />
      </Card>

      {stats.data && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Profissionais', stats.data.totals.profissionais],
            ['Com vínculo ativo', stats.data.totals.ativos],
            ['Vínculos', stats.data.totals.vinculos],
            ['Cadastros no mês', stats.data.totals.cadastros_mes],
          ].map(([l, v]) => (
            <Card key={l as string} className="px-4 py-3"><p className="text-xs text-slate-500">{l}</p><p className="text-lg font-semibold tabular-nums">{formatNumber(v as number)}</p></Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader title={meta.title} description={`Total: ${formatNumber(sum)} ${meta.unit}`} />
        {stats.isLoading ? <Spinner /> : stats.isError ? <ErrorState error={stats.error} onRetry={() => stats.refetch()} /> : !items.length ? <EmptyState title="Sem dados para os filtros selecionados" /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-5 py-2.5">Código</th><th className="px-5 py-2.5">Descrição</th><th className="px-5 py-2.5 text-right">Total</th><th className="w-1/3 px-5 py-2.5">Participação</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => {
                  const pct = sum ? (i.total / sum) * 100 : 0;
                  return (
                    <tr key={`${i.code}-${i.label}`}>
                      <td className="px-5 py-2.5 font-mono text-xs text-slate-500">{i.code ?? '—'}</td>
                      <td className="px-5 py-2.5 text-slate-800">{i.label}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">{formatNumber(i.total)}</td>
                      <td className="px-5 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand-600" style={{ width: `${pct}%` }} /></div>
                          <span className="w-12 text-right text-xs text-slate-500 tabular-nums">{pct.toFixed(1)}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
