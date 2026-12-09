import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileUp, RotateCcw, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/States';
import { useNetworkMunicipios } from '@/hooks/useNetworkMunicipios';
import {
  fetchInstitutionCodes,
  runInstitutionImport,
  type InstitutionImportRecord,
  type InstitutionImportSummary,
} from '@/services/institutions';
import { DEPENDENCIA_LABEL } from '@/types';
import { serverInconsistencies } from '@/utils/inconsistencias';
import {
  INSTITUTION_COLUMN_LABEL,
  INSTITUTION_TEMPLATE_NAME,
  INSTITUTION_TEMPLATE_URL,
  type InstitutionParseResult,
} from '@/utils/institutionSheet';
import { downloadBlob } from '@/utils/spreadsheet';
import { analyzeInstitutionsSheet } from '@/utils/analyzeSpreadsheet';
import { formatNumber } from '@/utils/format';
import { errorMessage } from '@/utils/errors';
import { DropZone, ImportHistoryCard, InconsistencyDownload, archiveImportFiles, Mini, SectionIntro, ServerErrorList, checkImportFile, isAbort, useAnalysis, usePagedRows } from './importParts';

interface Analysis {
  file: File;
  parsed: InstitutionParseResult;
  existing: Map<string, { nome: string | null; vinculos: number }>;
}

export default function InstitutionImport() {
  const queryClient = useQueryClient();
  const mun = useNetworkMunicipios();
  const inputRef = useRef<HTMLInputElement>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const analysisRun = useAnalysis();
  const [parseError, setParseError] = useState<string | null>(null);
  const [tab, setTab] = useState('erros');
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<InstitutionImportSummary | null>(null);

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
    const signal = analysisRun.start();
    try {
      // Leitura em segundo plano (Web Worker) enquanto os códigos já registrados são consultados
      const [parsed, existing] = await Promise.all([
        analyzeInstitutionsSheet(file, mun.ufCode, {
          signal,
          onProgress: (progress) => analysisRun.setStatus({ label: 'Lendo as linhas da planilha…', progress }),
        }),
        fetchInstitutionCodes(),
      ]);
      if (signal.aborted) return;
      setAnalysis({ file, parsed, existing });
      setTab(parsed.rows.some((r) => r.errors.length) ? 'erros' : 'previa');
    } catch (e) {
      if (!isAbort(e)) setParseError(errorMessage(e));
    } finally {
      if (!signal.aborted) analysisRun.done();
    }
  };

  const munName = useMemo(() => new Map(mun.municipios.map((m) => [String(m.code), m.nome])), [mun.municipios]);

  const stats = useMemo(() => {
    if (!analysis) return null;
    const rows = analysis.parsed.rows;
    const valid = rows.filter((r) => !r.errors.length);
    const existing = valid.filter((r) => analysis.existing.has(r.co_entidade));
    return {
      total: rows.length,
      invalid: rows.length - valid.length,
      valid,
      newOnes: valid.length - existing.length,
      existing: existing.length,
      linked: existing.reduce((a, r) => a + (analysis.existing.get(r.co_entidade)?.vinculos ?? 0), 0),
      errors: rows.flatMap((r) => r.errors.map((e) => ({ row: r.row, ...e }))),
    };
  }, [analysis]);

  const errorPages = usePagedRows(stats?.errors ?? []);
  const previewPages = usePagedRows(analysis?.parsed.rows ?? []);

  const confirmImport = async () => {
    if (!analysis || !stats) return;
    const records: InstitutionImportRecord[] = stats.valid.map((r) => ({
      row: r.row,
      co_entidade: r.co_entidade,
      nome: r.nome,
      co_municipio: Number(r.co_municipio),
      dependencia: r.dependencia!,
    }));
    setRunning({ done: 0, total: records.length });
    try {
      const r = await runInstitutionImport(analysis.file.name, records, stats.total, (done) => setRunning({ done, total: records.length }));
      // Guarda no histórico a planilha enviada e as inconsistências (da análise e as recusadas na gravação)
      await archiveImportFiles(r.import_id, analysis.file, [
        ...stats.errors.map((e) => ({ row: e.row, column: `${e.letter} · ${INSTITUTION_COLUMN_LABEL[e.column]}`, problem: e.message })),
        ...serverInconsistencies(r.errors, (key) => key),
      ]);
      setResult(r);
      setAnalysis(null);
      toast.success('Importação de instituições concluída.');
      for (const key of ['imports', 'institutions', 'professionals', 'links', 'stats']) void queryClient.invalidateQueries({ queryKey: [key] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRunning(null);
    }
  };

  const downloadTemplate = async () => {
    try {
      const res = await fetch(INSTITUTION_TEMPLATE_URL);
      if (!res.ok) throw new Error('Não foi possível carregar o modelo da planilha de instituições.');
      downloadBlob(await res.blob(), INSTITUTION_TEMPLATE_NAME);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <SectionIntro
        title="Instituições de ensino"
        description={
          <>
            Colunas: código IBGE do município, código INEP, nome da instituição e dependência administrativa
            (0 Não informada, 1 Estadual ou 2 Municipal; não pode ficar vazia). Instituições já registradas são atualizadas pelo código INEP. O município da instituição
            não altera o município de residência dos profissionais.
          </>
        }
        action={<Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => void downloadTemplate()}>Baixar modelo</Button>}
      />

      {result && <ResultCard result={result} onNew={resetAll} />}

      {!analysis && !result && (
        <DropZone
          status={analysisRun.status}
          error={parseError}
          inputRef={inputRef}
          onFile={(f) => void handleFile(f)}
          onCancel={() => { analysisRun.cancel(); resetAll(); }}
          hint="Somente .xlsx, até 10 MB, no modelo de cadastro de instituição de ensino (cabeçalho na linha 3 e dados a partir da linha 4)."
        />
      )}

      {analysis && stats && (
        analysis.parsed.missingColumns.length > 0 ? (
          <Card className="p-5">
            <div className="flex items-start gap-3">
              <XCircle className="h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="font-medium text-slate-900">A estrutura da planilha não corresponde ao modelo de instituições</p>
                <p className="mt-1 text-sm text-slate-600">Colunas não encontradas no cabeçalho ({analysis.parsed.missingColumns.length}):</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{analysis.parsed.missingColumns.map((c) => <Badge key={c} tone="danger">{c}</Badge>)}</div>
                <Button variant="secondary" className="mt-4" icon={<RotateCcw className="h-4 w-4" />} onClick={resetAll}>Escolher outro arquivo</Button>
              </div>
            </div>
          </Card>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Mini label="Linhas de dados" value={stats.total} />
              <Mini label="Linhas com erro" value={stats.invalid} tone={stats.invalid ? 'danger' : undefined} />
              <Mini label="Novas instituições" value={stats.newOnes} tone="success" />
              <Mini label="Já registradas (atualizar)" value={stats.existing} tone={stats.existing ? 'warning' : undefined} />
              <Mini label="Vínculos de profissionais" value={stats.linked} />
            </div>

            <Card className="mb-4">
              <CardHeader title={`Arquivo: ${analysis.file.name}`} description={`Aba “${analysis.parsed.sheetName}”, cabeçalho na linha ${analysis.parsed.headerRow}`} />
              <div className="px-5"><Tabs value={tab} onChange={setTab} items={[{ id: 'erros', label: 'Erros por linha e coluna', count: stats.errors.length }, { id: 'previa', label: 'Prévia dos registros', count: stats.total }]} /></div>
              <div className="max-h-[420px] overflow-auto">
                {tab === 'erros' ? (
                  stats.errors.length === 0 ? (
                    <EmptyState icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />} title="Nenhum erro encontrado" description="Todas as linhas atendem às regras do modelo de instituições." />
                  ) : (
                    <table className="min-w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                        <tr><th className="px-4 py-2">Linha</th><th className="px-4 py-2">Coluna</th><th className="px-4 py-2">Problema</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {errorPages.rows.map((e, i) => (
                          <tr key={i}>
                            <td className="px-4 py-2 tabular-nums">{e.row}</td>
                            <td className="px-4 py-2"><span className="font-mono text-xs">{e.letter}</span> · {INSTITUTION_COLUMN_LABEL[e.column]}</td>
                            <td className="px-4 py-2 text-red-700">{e.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                ) : (
                  <table className="min-w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                      <tr><th className="px-4 py-2">Linha</th><th className="px-4 py-2">INEP</th><th className="px-4 py-2">Nome</th><th className="px-4 py-2">Município</th><th className="px-4 py-2">Dependência</th><th className="px-4 py-2">Situação</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewPages.rows.map((r) => {
                        const ex = analysis.existing.get(r.co_entidade);
                        return (
                          <tr key={r.row} className={r.errors.length ? 'bg-red-50/40' : undefined}>
                            <td className="px-4 py-2 tabular-nums">{r.row}</td>
                            <td className="px-4 py-2 font-mono text-xs">{r.co_entidade || '—'}</td>
                            <td className="px-4 py-2">{r.nome || '—'}</td>
                            <td className="px-4 py-2">{munName.get(r.co_municipio) ?? (r.co_municipio || '—')}</td>
                            <td className="px-4 py-2">{r.dependencia === 'nao_informada' ? 'Não informada' : r.dependencia ? DEPENDENCIA_LABEL[r.dependencia] : (r.dependenciaRaw || '—')}</td>
                            <td className="px-4 py-2">
                              {r.errors.length ? <Badge tone="danger">{r.errors.length} erro(s)</Badge>
                                : ex ? <Badge tone="warning">Atualizar{ex.vinculos ? ` · ${formatNumber(ex.vinculos)} vínculo(s)` : ''}</Badge>
                                : <Badge tone="success">Nova</Badge>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              {tab === 'erros' ? errorPages.footer : previewPages.footer}
            </Card>

            <Card className="p-5">
              {stats.invalid > 0 && (
                <p className="mb-4 flex items-start gap-2 text-sm text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {formatNumber(stats.invalid)} linha(s) com erro não serão importadas. Corrija a planilha e importe novamente para incluí-las.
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
                {stats.invalid > 0 && (
                  <InconsistencyDownload
                    fileName={analysis.file.name}
                    disabled={!!running}
                    collect={() => stats.errors.map((e) => ({ row: e.row, column: `${e.letter} · ${INSTITUTION_COLUMN_LABEL[e.column]}`, problem: e.message }))}
                  />
                )}
                <Button icon={<FileUp className="h-4 w-4" />} loading={!!running} disabled={stats.valid.length === 0} onClick={() => void confirmImport()}>
                  Confirmar importação de {formatNumber(stats.valid.length)} instituição(ões)
                </Button>
              </div>
            </Card>
          </>
        )
      )}

      <ImportHistoryCard kind="instituicoes" />
    </div>
  );
}

function ResultCard({ result, onNew }: { result: InstitutionImportSummary; onNew: () => void }) {
  return (
    <Card className="mb-6 p-5">
      <div className="flex items-start gap-3">
        {result.failed ? <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600" /> : <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />}
        <div className="flex-1">
          <p className="font-medium text-slate-900">{result.failed ? 'Importação concluída com pendências' : 'Importação concluída'}</p>
          <p className="mt-1 text-sm text-slate-600">
            {formatNumber(result.inserted)} nova(s), {formatNumber(result.updated)} atualizada(s) e {formatNumber(result.failed)} rejeitada(s) pelo servidor.
            {' '}{formatNumber(result.links_created)} profissional(is) vinculado(s) às instituições importadas.
          </p>
          <ServerErrorList
            errors={result.errors}
            render={(e) => <>Linha {e.rows.join(', ')} (INEP {e.inep ?? '—'}): {e.fields ? Object.values(e.fields).join(' · ') : e.message}</>}
          />
          <Button variant="secondary" className="mt-4" icon={<Upload className="h-4 w-4" />} onClick={onNew}>Importar outro arquivo</Button>
        </div>
      </div>
    </Card>
  );
}
