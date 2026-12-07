import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileUp, Info, RotateCcw, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useLookups } from '@/hooks/useLookups';
import { fetchExistingCpfs, fetchImportHistory, runImport, type ImportSummary } from '@/services/imports';
import { buildTemplate, downloadBlob, groupRows, parseWorkbook, type ImportGroup, type ParseResult } from '@/utils/spreadsheet';
import { hideCpf } from '@/utils/masks';
import { formatDateTime, formatNumber } from '@/utils/format';
import { errorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';

const MAX_SIZE = 10 * 1024 * 1024;

interface Analysis {
  file: File;
  parsed: ParseResult;
  groups: ImportGroup[];
}

export default function ImportPage() {
  const queryClient = useQueryClient();
  const lookups = useLookups();
  const inputRef = useRef<HTMLInputElement>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [tab, setTab] = useState('erros');
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [dragging, setDragging] = useState(false);
  const history = useQuery({ queryKey: ['imports', 'history'], queryFn: fetchImportHistory });

  const resetAll = () => {
    setAnalysis(null);
    setParseError(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    resetAll();
    if (!/\.xlsx$/i.test(file.name)) return setParseError('Envie um arquivo no formato .xlsx (modelo oficial).');
    if (file.size > MAX_SIZE) return setParseError('O arquivo excede o limite de 10 MB.');
    if (!lookups.data) return setParseError('As tabelas de domínio ainda não foram carregadas. Tente novamente.');
    setAnalyzing(true);
    try {
      const parsed = await parseWorkbook(file, lookups.data);
      const cpfs = [...new Set(parsed.rows.map((r) => r.cpf).filter((c) => c.length === 11))];
      const existing = parsed.missingColumns.length ? new Set<string>() : await fetchExistingCpfs(cpfs);
      const groups = groupRows(parsed.rows, existing);
      setAnalysis({ file, parsed, groups });
      setTab(parsed.rows.some((r) => r.errors.length) ? 'erros' : 'previa');
    } catch (e) {
      setParseError(errorMessage(e));
    } finally {
      setAnalyzing(false);
    }
  };

  const stats = useMemo(() => {
    if (!analysis) return null;
    const rows = analysis.parsed.rows;
    const invalidRows = rows.filter((r) => r.errors.length).length;
    const validGroups = analysis.groups.filter((g) => g.valid);
    const blockedRows = analysis.groups.filter((g) => !g.valid).reduce((a, g) => a + g.rows.length, 0);
    return {
      total: rows.length,
      invalidRows,
      validGroups,
      existing: validGroups.filter((g) => g.existing).length,
      newOnes: validGroups.filter((g) => !g.existing).length,
      blockedRows,
      errors: rows.flatMap((r) => r.errors.map((e) => ({ row: r.row, ...e }))),
    };
  }, [analysis]);

  const confirmImport = async () => {
    if (!analysis || !stats) return;
    setRunning({ done: 0, total: stats.validGroups.length });
    try {
      const r = await runImport(analysis.file.name, mode, stats.validGroups, stats.total, (done) => setRunning({ done, total: stats.validGroups.length }));
      setResult(r);
      setAnalysis(null);
      toast.success('Importação concluída.');
      void queryClient.invalidateQueries({ queryKey: ['imports'] });
      void queryClient.invalidateQueries({ queryKey: ['professionals'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['institutions'] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRunning(null);
    }
  };

  const downloadTemplate = async () => downloadBlob(await buildTemplate(), 'modelo-cadastro-profissionais-educacao.xlsx');

  return (
    <div>
      <PageHeader
        title="Importação de planilhas"
        description="Importe arquivos XLSX no modelo oficial de 39 colunas. Todos os registros são validados antes da gravação."
        actions={<Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={downloadTemplate}>Baixar modelo oficial</Button>}
      />

      {result && <ResultCard result={result} onNew={resetAll} />}

      {!analysis && !result && (
        <Card className="p-5">
          <label
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void handleFile(e.dataTransfer.files[0]); }}
            className={cn('flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors', dragging ? 'border-brand-400 bg-brand-50' : 'border-slate-300 hover:border-brand-300 hover:bg-slate-50')}
          >
            {analyzing ? (
              <Spinner label="Analisando planilha…" className="py-0" />
            ) : (
              <>
                <Upload className="h-8 w-8 text-brand-600" />
                <p className="mt-3 text-sm font-medium text-slate-800">Arraste o arquivo aqui ou clique para selecionar</p>
                <p className="mt-1 text-xs text-slate-500">Somente .xlsx, até 10 MB. A linha de cabeçalho deve conter os identificadores técnicos (ex.: PROFISSIONAL_CPF).</p>
              </>
            )}
            <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => void handleFile(e.target.files?.[0])} disabled={analyzing} />
          </label>
          {parseError && (
            <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {parseError}
            </div>
          )}
        </Card>
      )}

      {analysis && stats && (
        <>
          {analysis.parsed.missingColumns.length > 0 ? (
            <Card className="p-5">
              <div className="flex items-start gap-3">
                <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <p className="font-medium text-slate-900">A estrutura da planilha não corresponde ao modelo oficial</p>
                  <p className="mt-1 text-sm text-slate-600">Colunas ausentes ({analysis.parsed.missingColumns.length}):</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">{analysis.parsed.missingColumns.map((c) => <Badge key={c} tone="danger">{c}</Badge>)}</div>
                  <Button variant="secondary" className="mt-4" icon={<RotateCcw className="h-4 w-4" />} onClick={resetAll}>Escolher outro arquivo</Button>
                </div>
              </div>
            </Card>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
                <Mini label="Linhas de dados" value={stats.total} />
                <Mini label="Linhas com erro" value={stats.invalidRows} tone={stats.invalidRows ? 'danger' : undefined} />
                <Mini label="Profissionais válidos" value={stats.validGroups.length} tone="success" />
                <Mini label="Novos" value={stats.newOnes} />
                <Mini label="CPF já cadastrado" value={stats.existing} tone={stats.existing ? 'warning' : undefined} />
              </div>

              {analysis.parsed.unknownColumns.length > 0 && (
                <p className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" /> Colunas não reconhecidas serão ignoradas: {analysis.parsed.unknownColumns.join(', ')}
                </p>
              )}

              <Card className="mb-4">
                <CardHeader title={`Arquivo: ${analysis.file.name}`} description={`Aba “${analysis.parsed.sheetName}”, cabeçalho técnico na linha ${analysis.parsed.headerRow}`} />
                <div className="px-5"><Tabs value={tab} onChange={setTab} items={[{ id: 'erros', label: 'Erros por linha e coluna', count: stats.errors.length }, { id: 'previa', label: 'Prévia dos registros', count: stats.total }]} /></div>
                <div className="max-h-[420px] overflow-auto">
                  {tab === 'erros' ? (
                    stats.errors.length === 0 ? (
                      <EmptyState icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />} title="Nenhum erro encontrado" description="Todas as linhas atendem às regras da planilha oficial." />
                    ) : (
                      <table className="min-w-full text-sm">
                        <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                          <tr><th className="px-4 py-2">Linha</th><th className="px-4 py-2">Coluna</th><th className="px-4 py-2">Problema</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stats.errors.map((e, i) => (
                            <tr key={i}>
                              <td className="px-4 py-2 tabular-nums">{e.row}</td>
                              <td className="px-4 py-2"><span className="font-mono text-xs">{e.letter} · {e.column}</span></td>
                              <td className="px-4 py-2 text-red-700">{e.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  ) : (
                    <table className="min-w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                        <tr><th className="px-4 py-2">Linha</th><th className="px-4 py-2">CPF</th><th className="px-4 py-2">Nome</th><th className="px-4 py-2">INEP</th><th className="px-4 py-2">Função</th><th className="px-4 py-2">Situação</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analysis.parsed.rows.map((r) => {
                          const g = analysis.groups.find((x) => x.rows.includes(r.row));
                          return (
                            <tr key={r.row} className={r.errors.length ? 'bg-red-50/40' : undefined}>
                              <td className="px-4 py-2 tabular-nums">{r.row}</td>
                              <td className="px-4 py-2 font-mono text-xs">{hideCpf(r.cpf)}</td>
                              <td className="px-4 py-2">{String(r.values.profissional_nome || '—')}</td>
                              <td className="px-4 py-2 font-mono text-xs">{String(r.values.co_entidade || '—')}</td>
                              <td className="px-4 py-2">{lookups.label('funcao', String(r.values.co_funcao))}</td>
                              <td className="px-4 py-2">
                                {r.errors.length ? <Badge tone="danger">{r.errors.length} erro(s)</Badge> : g && !g.valid ? <Badge tone="warning">Bloqueada por outra linha do CPF</Badge> : g?.existing ? <Badge tone="warning">CPF já cadastrado</Badge> : <Badge tone="success">Válida</Badge>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </Card>

              <Card className="p-5">
                {stats.existing > 0 && (
                  <fieldset className="mb-4">
                    <legend className="text-sm font-medium text-slate-800">Profissionais com CPF já cadastrado ({stats.existing})</legend>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:gap-6">
                      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="radio" className="accent-brand-700" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Ignorar (manter os dados atuais)</label>
                      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="radio" className="accent-brand-700" checked={mode === 'update'} onChange={() => setMode('update')} /> Atualizar dados e incluir novos vínculos</label>
                    </div>
                  </fieldset>
                )}
                {stats.blockedRows > 0 && (
                  <p className="mb-4 flex items-start gap-2 text-sm text-amber-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    {formatNumber(stats.blockedRows)} linha(s) não serão importadas por conterem erros (ou pertencerem a um CPF com erro). Corrija a planilha e importe novamente para incluí-las.
                  </p>
                )}
                {running && (
                  <div className="mb-4">
                    <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Importando…</span><span>{running.done} de {running.total}</span></div>
                    <div className="h-2 rounded-full bg-slate-200"><div className="h-2 rounded-full bg-brand-700 transition-all" style={{ width: `${(running.done / Math.max(1, running.total)) * 100}%` }} /></div>
                  </div>
                )}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="secondary" onClick={resetAll} disabled={!!running}>Cancelar importação</Button>
                  <Button icon={<FileUp className="h-4 w-4" />} loading={!!running} disabled={stats.validGroups.length === 0} onClick={() => void confirmImport()}>
                    Confirmar importação de {formatNumber(stats.validGroups.length)} profissional(is)
                  </Button>
                </div>
              </Card>
            </>
          )}
        </>
      )}

      <Card className="mt-6">
        <CardHeader title="Importações anteriores" description="Registro das últimas 20 importações" />
        {history.isLoading ? <Spinner /> : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : !history.data?.length ? (
          <EmptyState title="Nenhuma importação realizada" />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-4 py-2">Data</th><th className="px-4 py-2">Arquivo</th><th className="px-4 py-2">Usuário</th><th className="px-4 py-2">Novos</th><th className="px-4 py-2">Atualizados</th><th className="px-4 py-2">Vínculos</th><th className="px-4 py-2">Ignorados</th><th className="px-4 py-2">Falhas</th><th className="px-4 py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.data.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(h.created_at)}</td>
                    <td className="max-w-56 truncate px-4 py-2" title={h.file_name}>{h.file_name}</td>
                    <td className="px-4 py-2">{h.user_email ?? '—'}</td>
                    <td className="px-4 py-2 tabular-nums">{h.inserted}</td>
                    <td className="px-4 py-2 tabular-nums">{h.updated}</td>
                    <td className="px-4 py-2 tabular-nums">{h.links_created}</td>
                    <td className="px-4 py-2 tabular-nums">{h.skipped}</td>
                    <td className="px-4 py-2 tabular-nums">{h.failed}</td>
                    <td className="px-4 py-2"><Badge tone={h.status === 'concluida' ? 'success' : h.status === 'falhou' ? 'danger' : 'warning'}>{h.status === 'concluida' ? 'Concluída' : h.status === 'falhou' ? 'Falhou' : 'Parcial'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: number; tone?: 'success' | 'danger' | 'warning' }) {
  const color = tone === 'success' ? 'text-emerald-700' : tone === 'danger' ? 'text-red-700' : tone === 'warning' ? 'text-amber-700' : 'text-slate-900';
  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={cn('mt-0.5 text-xl font-semibold tabular-nums', color)}>{formatNumber(value)}</p>
    </Card>
  );
}

function ResultCard({ result, onNew }: { result: ImportSummary; onNew: () => void }) {
  return (
    <Card className="mb-6 p-5">
      <div className="flex items-start gap-3">
        {result.failed ? <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600" /> : <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />}
        <div className="flex-1">
          <p className="font-medium text-slate-900">{result.failed ? 'Importação concluída com pendências' : 'Importação concluída'}</p>
          <p className="mt-1 text-sm text-slate-600">
            {formatNumber(result.inserted)} novo(s), {formatNumber(result.updated)} atualizado(s), {formatNumber(result.links_created)} vínculo(s) incluído(s), {formatNumber(result.skipped)} ignorado(s) e {formatNumber(result.failed)} rejeitado(s) pelo servidor.
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-3 max-h-48 space-y-1 overflow-auto rounded-md border border-red-100 bg-red-50/50 p-3 text-sm text-red-700">
              {result.errors.map((e, i) => (
                <li key={i}>Linha(s) {e.rows.join(', ')} ({e.cpf ?? 'CPF —'}): {e.fields ? Object.entries(e.fields).map(([k, m]) => `${k}: ${m}`).join(' · ') : e.message}</li>
              ))}
            </ul>
          )}
          <Button variant="secondary" className="mt-4" icon={<Upload className="h-4 w-4" />} onClick={onNew}>Importar outro arquivo</Button>
        </div>
      </div>
    </Card>
  );
}
