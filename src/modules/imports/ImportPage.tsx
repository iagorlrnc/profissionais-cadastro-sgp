import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, CheckCircle2, FileSpreadsheet, FileUp, Info, RotateCcw, Upload, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/States';
import { useLookups } from '@/hooks/useLookups';
import { fetchExistingCpfs, runImport, type ImportSummary } from '@/services/imports';
import { buildTemplate, downloadBlob, groupRows, yieldToBrowser, type ImportGroup, type ParseResult } from '@/utils/spreadsheet';
import { analyzeProfessionalsSheet } from '@/utils/analyzeSpreadsheet';
import { hideCpf } from '@/utils/masks';
import { formatNumber } from '@/utils/format';
import { errorMessage } from '@/utils/errors';
import { DropZone, ImportHistoryCard, InconsistencyDownload, archiveImportFiles, Mini, SectionIntro, ServerErrorList, checkImportFile, isAbort, useAnalysis, usePagedRows } from './importParts';
import { serverInconsistencies, type Inconsistency } from '@/utils/inconsistencias';
import { FIELDS } from '@/schemas/fields';
import InstitutionImport from './InstitutionImport';

type Part = 'profissionais' | 'instituicoes';

interface Analysis {
  file: File;
  parsed: ParseResult;
  groups: ImportGroup[];
  /** Grupo (CPF) de cada linha da planilha, para a prévia não percorrer todos os grupos a cada linha */
  groupByRow: Map<number, ImportGroup>;
}

export default function ImportPage() {
  const [part, setPart] = useState<Part>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tipo') === 'instituicoes' ? 'instituicoes' : 'profissionais');
  const choose = (id: string) => {
    const next = id as Part;
    setPart(next);
    const url = new URL(window.location.href);
    if (next === 'instituicoes') url.searchParams.set('tipo', 'instituicoes'); else url.searchParams.delete('tipo');
    window.history.replaceState(window.history.state, '', url);
  };
  return (
    <div>
      <PageHeader
        title="Importação de planilhas"
        description="Importe planilhas XLSX de profissionais ou de instituições de ensino. Todos os registros são validados antes da gravação."
      />
      <div className="mb-5">
        <Tabs
          value={part}
          onChange={choose}
          items={[
            { id: 'profissionais', label: 'Profissionais', icon: <Users className="h-4 w-4" /> },
            { id: 'instituicoes', label: 'Instituições de ensino', icon: <Building2 className="h-4 w-4" /> },
          ]}
        />
      </div>
      {part === 'profissionais' ? <ProfessionalImport key="profissionais" /> : <InstitutionImport key="instituicoes" />}
    </div>
  );
}

function ProfessionalImport() {
  const queryClient = useQueryClient();
  const lookups = useLookups();
  const inputRef = useRef<HTMLInputElement>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const analysisRun = useAnalysis();
  const [parseError, setParseError] = useState<string | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [tab, setTab] = useState('erros');
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);

  const resetAll = () => {
    setAnalysis(null);
    setParseError(null);
    setResult(null);
    errorPages.reset();
    previewPages.reset();
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    resetAll();
    const invalid = checkImportFile(file);
    if (invalid) return setParseError(invalid);
    if (!lookups.data) return setParseError('As tabelas de domínio ainda não foram carregadas. Tente novamente.');
    const signal = analysisRun.start();
    try {
      // Leitura e validação em segundo plano (Web Worker): a tela continua respondendo
      const parsed = await analyzeProfessionalsSheet(file, lookups.data, {
        signal,
        onProgress: (progress) => analysisRun.setStatus({ label: 'Validando as linhas da planilha…', progress }),
      });
      let existing = new Set<string>();
      if (!parsed.missingColumns.length) {
        analysisRun.setStatus({ label: 'Conferindo CPFs já cadastrados…' });
        const cpfs = [...new Set(parsed.rows.map((r) => r.cpf).filter((c) => c.length === 11))];
        existing = await fetchExistingCpfs(cpfs);
      }
      if (signal.aborted) return;
      analysisRun.setStatus({ label: 'Agrupando vínculos por CPF…' });
      await yieldToBrowser();
      const groups = groupRows(parsed.rows, existing);
      const groupByRow = new Map<number, ImportGroup>();
      for (const g of groups) for (const row of g.rows) groupByRow.set(row, g);
      if (signal.aborted) return;
      setAnalysis({ file, parsed, groups, groupByRow });
      setTab(parsed.rows.some((r) => r.errors.length) ? 'erros' : 'previa');
    } catch (e) {
      if (!isAbort(e)) setParseError(errorMessage(e));
    } finally {
      if (!signal.aborted) analysisRun.done();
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

  const errorPages = usePagedRows(stats?.errors ?? []);
  const previewPages = usePagedRows(analysis?.parsed.rows ?? []);

  /** Erros de cada linha e as linhas que ficam de fora por erro em outra linha do mesmo CPF */
  const collectInconsistencies = (): Inconsistency[] => {
    if (!analysis) return [];
    const withErrors = new Set<number>();
    const items: Inconsistency[] = [];
    for (const r of analysis.parsed.rows) {
      if (!r.errors.length) continue;
      withErrors.add(r.row);
      for (const e of r.errors) items.push({ row: r.row, column: `${e.letter} · ${e.column}`, problem: e.message });
    }
    for (const g of analysis.groups) {
      if (g.valid) continue;
      const bad = g.rows.filter((n) => withErrors.has(n));
      for (const n of g.rows) {
        if (!withErrors.has(n)) items.push({ row: n, column: '', problem: `Linha não importada: o mesmo CPF tem erro na(s) linha(s) ${bad.join(', ')}.` });
      }
    }
    return items;
  };

  const confirmImport = async () => {
    if (!analysis || !stats) return;
    setRunning({ done: 0, total: stats.validGroups.length });
    try {
      const r = await runImport(analysis.file.name, mode, stats.validGroups, stats.total, (done) => setRunning({ done, total: stats.validGroups.length }));
      // Guarda no histórico a planilha enviada e as inconsistências (da análise e as recusadas na gravação)
      const columnLabel = (key: string) => { const d = FIELDS.find((x) => x.key === key.toUpperCase() || x.column === key); return d ? `${d.letter} · ${d.key}` : key; };
      await archiveImportFiles(r.import_id, analysis.file, [...collectInconsistencies(), ...serverInconsistencies(r.errors, columnLabel)]);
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
      <SectionIntro
        title="Profissionais da educação"
        description="Planilha no modelo oficial de 39 colunas (cadastro e vínculos dos profissionais)."
        action={<Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={downloadTemplate}>Baixar modelo oficial</Button>}
      />

      {result && <ResultCard result={result} onNew={resetAll} />}

      {!analysis && !result && (
        <DropZone
          status={analysisRun.status}
          error={parseError}
          inputRef={inputRef}
          onFile={(f) => void handleFile(f)}
          onCancel={() => { analysisRun.cancel(); resetAll(); }}
          hint="Somente .xlsx, até 10 MB. A linha de cabeçalho deve conter os identificadores técnicos (ex.: PROFISSIONAL_CPF)."
        />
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
                          {errorPages.rows.map((e, i) => (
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
                    <>
                    <table className="min-w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                        <tr><th className="px-4 py-2">Linha</th><th className="px-4 py-2">CPF</th><th className="px-4 py-2">Nome</th><th className="px-4 py-2">INEP</th><th className="px-4 py-2">Função</th><th className="px-4 py-2">Situação</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {previewPages.rows.map((r) => {
                          const g = analysis.groupByRow.get(r.row);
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
                    </>
                  )}
                </div>
                {tab === 'erros' ? errorPages.footer : previewPages.footer}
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
                  {(stats.invalidRows > 0 || stats.blockedRows > 0) && (
                    <InconsistencyDownload fileName={analysis.file.name} collect={collectInconsistencies} disabled={!!running} />
                  )}
                  <Button icon={<FileUp className="h-4 w-4" />} loading={!!running} disabled={stats.validGroups.length === 0} onClick={() => void confirmImport()}>
                    Confirmar importação de {formatNumber(stats.validGroups.length)} profissional(is)
                  </Button>
                </div>
              </Card>
            </>
          )}
        </>
      )}

      <ImportHistoryCard kind="profissionais" />
    </div>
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
          <ServerErrorList
            errors={result.errors}
            render={(e) => <>Linha(s) {e.rows.join(', ')} ({e.cpf ?? 'CPF —'}): {e.fields ? Object.entries(e.fields).map(([k, m]) => `${k}: ${m}`).join(' · ') : e.message}</>}
          />
          <Button variant="secondary" className="mt-4" icon={<Upload className="h-4 w-4" />} onClick={onNew}>Importar outro arquivo</Button>
        </div>
      </div>
    </Card>
  );
}
