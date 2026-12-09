import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileSpreadsheet, FileWarning, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { buildInconsistencyFile, type AnalysisProgress } from '@/utils/analyzeSpreadsheet';
import { inconsistencyFileName, type Inconsistency } from '@/utils/inconsistencias';
import { downloadBlob } from '@/utils/spreadsheet';
import { errorMessage } from '@/utils/errors';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { downloadImportFile, fetchImportHistory, saveImportFiles } from '@/services/imports';
import type { ImportHistory } from '@/types';
import { formatDateTime, formatNumber } from '@/utils/format';
import { cn } from '@/utils/cn';

export const MAX_IMPORT_SIZE = 10 * 1024 * 1024;

/** Mensagem de erro para arquivos fora do padrão aceito (ou null se o arquivo pode ser lido) */
export function checkImportFile(file: File): string | null {
  if (!/\.xlsx$/i.test(file.name)) return 'Envie um arquivo no formato .xlsx.';
  if (file.size > MAX_IMPORT_SIZE) return 'O arquivo excede o limite de 10 MB.';
  return null;
}

export function Mini({ label, value, tone }: { label: string; value: number; tone?: 'success' | 'danger' | 'warning' }) {
  const color = tone === 'success' ? 'text-emerald-700' : tone === 'danger' ? 'text-red-700' : tone === 'warning' ? 'text-amber-700' : 'text-slate-900';
  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={cn('mt-0.5 text-xl font-semibold tabular-nums', color)}>{formatNumber(value)}</p>
    </Card>
  );
}

export function SectionIntro({ title, description, action }: { title: string; description: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="mt-0.5 text-sm text-slate-600">{description}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Etapa da análise exibida enquanto a planilha é lida (null quando não há análise em andamento) */
export interface AnalysisStatus {
  label: string;
  progress?: AnalysisProgress | null;
}

/**
 * Controla a análise em andamento: permite cancelar e cancela sozinha ao sair da tela.
 * start() devolve o AbortSignal a repassar para a análise.
 */
export function useAnalysis() {
  const controller = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<AnalysisStatus | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const start = useCallback(() => {
    controller.current?.abort();
    controller.current = new AbortController();
    setStatus({ label: 'Lendo o arquivo…' });
    return controller.current.signal;
  }, []);
  const cancel = useCallback(() => { controller.current?.abort(); setStatus(null); }, []);
  const done = useCallback(() => { controller.current = null; setStatus(null); }, []);
  return { status, setStatus, start, cancel, done };
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

function AnalysisProgressView({ status, onCancel }: { status: AnalysisStatus; onCancel: () => void }) {
  const p = status.progress;
  const pct = p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-3 py-4" role="status" aria-live="polite">
      <Spinner label={status.label} className="py-0" />
      {pct !== null && (
        <div className="w-full">
          <div className="mb-1 flex justify-between text-xs text-slate-500">
            <span>Linha {formatNumber(p!.done)} de {formatNumber(p!.total)}</span><span>{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-200"><div className="h-2 rounded-full bg-brand-700 transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
      )}
      <Button variant="secondary" size="sm" onClick={onCancel}>Cancelar análise</Button>
    </div>
  );
}

export function DropZone({ status, hint, error, inputRef, onFile, onCancel }: {
  status: AnalysisStatus | null;
  hint: string;
  error: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFile: (file: File | undefined) => void;
  onCancel: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const analyzing = status !== null;
  if (analyzing) {
    return (
      <Card className="flex justify-center p-5">
        <AnalysisProgressView status={status} onCancel={onCancel} />
      </Card>
    );
  }
  return (
    <Card className="p-5">
      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files[0]); }}
        className={cn('flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors', dragging ? 'border-brand-400 bg-brand-50' : 'border-slate-300 hover:border-brand-300 hover:bg-slate-50')}
      >
        <Upload className="h-8 w-8 text-brand-600" />
        <p className="mt-3 text-sm font-medium text-slate-800">Arraste o arquivo aqui ou clique para selecionar</p>
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
        <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}
    </Card>
  );
}

const STATUS: Record<ImportHistory['status'], { label: string; tone: 'success' | 'danger' | 'warning' }> = {
  concluida: { label: 'Concluída', tone: 'success' },
  falhou: { label: 'Falhou', tone: 'danger' },
  parcial: { label: 'Parcial', tone: 'warning' },
};

/**
 * Guarda no histórico a planilha enviada e a de inconsistências (gerada em segundo plano).
 * Uma falha aqui não desfaz a importação: só avisa que os arquivos não ficaram guardados.
 */
export async function archiveImportFiles(importId: string, file: File, items: Inconsistency[]): Promise<void> {
  if (!importId) return;
  try {
    const inconsistencies = items.length
      ? { blob: await buildInconsistencyFile(items, `Inconsistências de ${file.name}`), total: items.length }
      : null;
    await saveImportFiles(importId, file, inconsistencies);
  } catch (e) {
    toast.warning(`A importação foi concluída, mas os arquivos não foram guardados no histórico: ${errorMessage(e)}`);
  }
}

function HistoryDownload({ path, fileName, label, emptyTitle, icon }: { path: string | null; fileName: string; label: string; emptyTitle: string; icon: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!path) return;
    setBusy(true);
    try {
      downloadBlob(await downloadImportFile(path), fileName);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={icon}
      loading={busy}
      disabled={!path}
      title={path ? `Baixar: ${fileName}` : emptyTitle}
      aria-label={path ? `${label}: ${fileName}` : emptyTitle}
      onClick={() => void download()}
    >
      {label}
    </Button>
  );
}

export function ImportHistoryCard({ kind }: { kind: ImportHistory['kind'] }) {
  const history = useQuery({ queryKey: ['imports', 'history', kind], queryFn: () => fetchImportHistory(kind) });
  const inst = kind === 'instituicoes';
  const cols: { header: string; value: (h: ImportHistory) => number }[] = inst
    ? [
        { header: 'Novas', value: (h) => h.inserted },
        { header: 'Atualizadas', value: (h) => h.updated },
        { header: 'Profissionais vinculados', value: (h) => h.links_created },
        { header: 'Falhas', value: (h) => h.failed },
      ]
    : [
        { header: 'Novos', value: (h) => h.inserted },
        { header: 'Atualizados', value: (h) => h.updated },
        { header: 'Vínculos', value: (h) => h.links_created },
        { header: 'Ignorados', value: (h) => h.skipped },
        { header: 'Falhas', value: (h) => h.failed },
      ];
  return (
    <Card className="mt-6">
      <CardHeader title="Importações anteriores" description={`Registro das últimas 20 importações de ${inst ? 'instituições de ensino' : 'profissionais'}, com a planilha enviada e as inconsistências encontradas`} />
      {history.isLoading ? <Spinner /> : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : !history.data?.length ? (
        <EmptyState title="Nenhuma importação realizada" />
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2">Data e hora</th><th className="px-4 py-2">Arquivo</th><th className="px-4 py-2">Importado por</th>
                {cols.map((c) => <th key={c.header} className="px-4 py-2">{c.header}</th>)}
                <th className="px-4 py-2">Status</th>
                <th className="sticky right-0 bg-slate-50 px-4 py-2 text-right shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.15)]">Downloads</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.data.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">{formatDateTime(h.created_at)}</td>
                  <td className="max-w-56 truncate px-4 py-2" title={h.file_name}>{h.file_name}</td>
                  <td className="px-4 py-2">
                    <span className="block whitespace-nowrap">{h.user_name ?? h.user_email ?? '—'}</span>
                    {h.user_name && h.user_email && <span className="block text-xs text-slate-500">{h.user_email}</span>}
                  </td>
                  {cols.map((c) => <td key={c.header} className="px-4 py-2 tabular-nums">{formatNumber(c.value(h))}</td>)}
                  <td className="px-4 py-2"><Badge tone={STATUS[h.status].tone}>{STATUS[h.status].label}</Badge></td>
                  <td className="sticky right-0 bg-white px-4 py-2 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.15)]">
                    <div className="flex justify-end gap-2 whitespace-nowrap">
                      <HistoryDownload
                        path={h.file_path}
                        fileName={h.file_name}
                        label="Planilha"
                        emptyTitle={h.arquivos_removidos_em ? 'Planilha removida ao fim do prazo de retenção' : 'Planilha enviada não guardada (importação anterior a este recurso)'}
                        icon={<FileSpreadsheet className="h-4 w-4" />}
                      />
                      <HistoryDownload
                        path={h.inconsistencias_path}
                        fileName={inconsistencyFileName(h.file_name)}
                        label={h.inconsistencias_total ? `Inconsistências (${formatNumber(h.inconsistencias_total)})` : 'Inconsistências'}
                        emptyTitle={h.arquivos_removidos_em ? 'Planilha removida ao fim do prazo de retenção' : h.file_path ? 'Nenhuma inconsistência nesta importação' : 'Planilha de inconsistências não guardada'}
                        icon={<FileWarning className="h-4 w-4" />}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export const PREVIEW_PAGE_SIZE = 100;

/** Paginação das tabelas de prévia e de erros: só a página atual é desenhada na tela */
export function usePagedRows<T>(items: T[], pageSize = PREVIEW_PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages);
  const rows = items.slice((current - 1) * pageSize, current * pageSize);
  const footer = items.length > pageSize
    ? <Pagination page={current} pageSize={pageSize} total={items.length} onPageChange={setPage} />
    : null;
  return { rows, footer, reset: () => setPage(1) };
}

/** Lista de erros devolvidos pelo servidor, limitada para não desenhar milhares de itens de uma vez */
export function ServerErrorList<T>({ errors, render, limit = 300 }: { errors: T[]; render: (e: T) => ReactNode; limit?: number }) {
  if (!errors.length) return null;
  return (
    <ul className="mt-3 max-h-48 space-y-1 overflow-auto rounded-md border border-red-100 bg-red-50/50 p-3 text-sm text-red-700">
      {errors.slice(0, limit).map((e, i) => <li key={i}>{render(e)}</li>)}
      {errors.length > limit && (
        <li className="font-medium">… e mais {formatNumber(errors.length - limit)} erro(s) não exibido(s). Corrija os erros listados e importe o arquivo novamente.</li>
      )}
    </ul>
  );
}

/**
 * Baixa a planilha de inconsistências (linha, coluna e problema), gerada em segundo plano.
 * collect() monta a lista só no clique, para não pesar na prévia.
 */
export function InconsistencyDownload({ fileName, collect, disabled }: { fileName: string; collect: () => Inconsistency[]; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const items = collect();
      if (!items.length) return void toast.info('Nenhuma inconsistência encontrada.');
      const blob = await buildInconsistencyFile(items, `Inconsistências de ${fileName}`);
      downloadBlob(blob, inconsistencyFileName(fileName));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" icon={<FileDown className="h-4 w-4" />} loading={busy} disabled={disabled} onClick={() => void download()}>
      {busy ? 'Gerando planilha…' : 'Baixar planilha de inconsistências'}
    </Button>
  );
}
