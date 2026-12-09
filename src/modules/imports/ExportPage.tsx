import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { FiltersBar, cleanFilters, useInstitutionOptions } from '@/components/filters/FiltersBar';
import { listProfessionals } from '@/services/professionals';
import { fetchStats } from '@/services/stats';
import { exportProfessionals, type ExportFormat } from '@/services/exports';
import { useDebounce } from '@/hooks/useDebounce';
import { FIELDS } from '@/schemas/fields';
import type { ProfessionalFilters } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatNumber } from '@/utils/format';
import { cn } from '@/utils/cn';
import { useAuth } from '@/hooks/useAuth';
import { fetchNetworks } from '@/services/networks';
import type { FilterField } from '@/components/filters/FiltersBar';

type Scope = 'todos' | 'rede' | 'filtrados' | 'ativos' | 'instituicao';

const SCOPES: { id: Scope; title: string; description: string }[] = [
  { id: 'todos', title: 'Todos os profissionais', description: 'Todos os cadastros e vínculos.' },
  { id: 'filtrados', title: 'Profissionais filtrados', description: 'Aplique filtros de pesquisa, município, instituição e vínculo.' },
  { id: 'ativos', title: 'Somente ativos', description: 'Profissionais e vínculos com situação “Ativo”.' },
  { id: 'instituicao', title: 'Uma instituição específica', description: 'Vínculos lotados na instituição selecionada.' },
];

/** Superadmin: planilha geral ou por estado, sem escolha por instituição ou pesquisa por nome */
const SUPER_SCOPES: { id: Scope; title: string; description: string }[] = [
  { id: 'todos', title: 'Planilha geral', description: 'Todos os cadastros e vínculos de todas as redes de ensino.' },
  { id: 'rede', title: 'Por estado', description: 'Todos os cadastros e vínculos da rede de ensino do estado selecionado.' },
  { id: 'filtrados', title: 'Filtrada', description: 'Combine estado, período, município, escolaridade e vínculo.' },
  { id: 'ativos', title: 'Somente ativos', description: 'Profissionais e vínculos com situação “Ativo”, de todas as redes.' },
];
const SUPER_FILTERS: FilterField[] = ['rede', 'period', 'municipio', 'dependencia', 'escolaridade', 'situacao', 'tipo_vinculo', 'ativos'];
const NETWORK_FILTERS: FilterField[] = ['search', 'period', 'municipio', 'dependencia', 'entidade', 'escolaridade', 'situacao', 'tipo_vinculo', 'ativos'];

export default function ExportPage() {
  const { isSuperadmin } = useAuth();
  const scopes = isSuperadmin ? SUPER_SCOPES : SCOPES;
  const institutions = useInstitutionOptions(!isSuperadmin);
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks, enabled: isSuperadmin, staleTime: 5 * 60 * 1000 });
  const [rede, setRede] = useState('');
  const [scope, setScope] = useState<Scope>('todos');
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [filters, setFilters] = useState<ProfessionalFilters>({});
  const [entidade, setEntidade] = useState('');
  const [busy, setBusy] = useState(false);
  const debouncedSearch = useDebounce(filters.search ?? '');

  const effective = useMemo<ProfessionalFilters>(() => {
    if (scope === 'filtrados') return cleanFilters({ ...filters, search: debouncedSearch });
    if (scope === 'ativos') return { ativos: true };
    if (scope === 'instituicao') return entidade ? { entidade } : {};
    if (scope === 'rede') return rede ? { rede } : {};
    return {};
  }, [scope, filters, debouncedSearch, entidade, rede]);

  const disabled = (scope === 'instituicao' && !entidade) || (scope === 'rede' && !rede);
  const count = useQuery({
    queryKey: ['professionals', 'count', isSuperadmin, effective],
    // O superadmin não lê cadastros pela API: a contagem vem dos indicadores agregados
    queryFn: async () => isSuperadmin
      ? { total: (await fetchStats(effective)).totals.profissionais }
      : listProfessionals({ filters: effective, sort: { column: 'profissional_nome', ascending: true }, page: 1, pageSize: 1 }),
    enabled: !disabled,
  });

  const run = async () => {
    setBusy(true);
    try {
      const sigla = networks.data?.find((n) => n.id === (scope === 'rede' ? rede : filters.rede))?.sigla;
      const prefix = scope === 'instituicao' ? `profissionais_inep_${entidade}`
        : scope === 'rede' ? `profissionais_${sigla ?? 'rede'}`
        : isSuperadmin && scope === 'todos' ? 'profissionais_todas_redes'
        : `profissionais_${scope}${sigla ? `_${sigla}` : ''}`;
      const n = await exportProfessionals(effective, format, prefix);
      toast.success(`Arquivo gerado com ${formatNumber(n)} linha(s).`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Exportação de dados" description="Gere arquivos no layout oficial: 39 colunas com os nomes técnicos e a ordem original da planilha, uma linha por vínculo." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="1. O que exportar" />
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              {scopes.map((s) => (
                <label key={s.id} className={cn('flex cursor-pointer gap-3 rounded-lg border p-4 transition-colors', scope === s.id ? 'border-brand-400 bg-brand-50' : 'border-slate-200 hover:border-slate-300')}>
                  <input type="radio" name="scope" className="mt-0.5 accent-brand-700" checked={scope === s.id} onChange={() => setScope(s.id)} />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{s.title}</span>
                    <span className="block text-xs text-slate-500">{s.description}</span>
                  </span>
                </label>
              ))}
            </div>
            {scope === 'filtrados' && (
              <div className="border-t border-slate-100 p-5">
                <FiltersBar value={filters} onChange={setFilters} fields={isSuperadmin ? SUPER_FILTERS : NETWORK_FILTERS} />
              </div>
            )}
            {scope === 'rede' && (
              <div className="border-t border-slate-100 p-5">
                <label className="block max-w-xl">
                  <span className="mb-1 block text-xs font-medium text-slate-500">Estado (rede de ensino)</span>
                  <Select value={rede} onChange={(e) => setRede(e.target.value)}>
                    <option value="">Selecione…</option>
                    {networks.data?.map((n) => <option key={n.id} value={n.id}>{n.sigla.toUpperCase()} · {n.nome}</option>)}
                  </Select>
                </label>
              </div>
            )}
            {scope === 'instituicao' && (
              <div className="border-t border-slate-100 p-5">
                <label className="block max-w-xl">
                  <span className="mb-1 block text-xs font-medium text-slate-500">Instituição</span>
                  <Select value={entidade} onChange={(e) => setEntidade(e.target.value)}>
                    <option value="">Selecione…</option>
                    {institutions.data?.map((i) => <option key={i.id} value={i.co_entidade}>{i.nome ? `${i.nome} — ` : ''}{i.co_entidade}</option>)}
                  </Select>
                </label>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="2. Formato do arquivo" />
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              {([
                { id: 'xlsx', title: 'Excel (XLSX)', desc: 'Cabeçalho igual ao modelo: grupos, identificadores técnicos e descrições.', icon: FileSpreadsheet },
                { id: 'csv', title: 'CSV', desc: 'UTF-8, separador “;”, primeira linha com os identificadores técnicos.', icon: FileText },
              ] as const).map((f) => (
                <label key={f.id} className={cn('flex cursor-pointer gap-3 rounded-lg border p-4 transition-colors', format === f.id ? 'border-brand-400 bg-brand-50' : 'border-slate-200 hover:border-slate-300')}>
                  <input type="radio" name="format" className="mt-0.5 accent-brand-700" checked={format === f.id} onChange={() => setFormat(f.id)} />
                  <f.icon className="h-5 w-5 shrink-0 text-brand-700" />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{f.title}</span>
                    <span className="block text-xs text-slate-500">{f.desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card className="p-5 lg:sticky lg:top-24">
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Resumo</p>
            <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">{disabled ? '—' : count.isLoading ? '…' : formatNumber(count.data?.total)}</p>
            <p className="text-sm text-slate-500">profissional(is) selecionado(s)</p>
            <Button className="mt-5 w-full" size="lg" icon={<Download className="h-4 w-4" />} loading={busy} disabled={disabled || !count.data?.total} onClick={() => void run()}>
              Gerar {format.toUpperCase()}
            </Button>
            <p className="mt-3 text-xs text-slate-500">O arquivo contém dados pessoais. A exportação fica registrada no histórico de alterações. Armazene e compartilhe o arquivo apenas para a finalidade autorizada.</p>
          </Card>
          <Card className="p-5">
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Colunas ({FIELDS.length})</p>
            <ol className="mt-2 max-h-72 space-y-0.5 overflow-auto font-mono text-[11px] text-slate-600">
              {FIELDS.map((d) => <li key={d.key}><span className="inline-block w-7 text-slate-400">{d.letter}</span>{d.key}</li>)}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
