import type { LookupItem } from '@/types';
import { parseWorkbook, type ParseResult } from './spreadsheet';
import { parseInstitutionWorkbook, type InstitutionParseResult } from './institutionSheet';
import { buildInconsistencyXlsx, type Inconsistency } from './inconsistencias';

/**
 * Trabalho pesado com planilhas em um Web Worker (leitura/validação e geração da planilha de
 * inconsistências), para a tela continuar respondendo com arquivos grandes. Se o navegador não
 * conseguir iniciar o worker, o trabalho roda na própria página (mais lento, mas sem travar a leitura,
 * que faz pausas periódicas).
 */

export type AnalysisRequest =
  | { kind: 'profissionais'; buffer: ArrayBuffer; lookups: LookupItem[] }
  | { kind: 'instituicoes'; buffer: ArrayBuffer; ufCode: number | null }
  | { kind: 'inconsistencias'; items: Inconsistency[]; title: string };

export type AnalysisResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: ParseResult | InstitutionParseResult | ArrayBuffer }
  | { type: 'error'; message: string };

export interface AnalysisProgress {
  done: number;
  total: number;
}

type Options = { onProgress?: (p: AnalysisProgress) => void; signal?: AbortSignal };

const aborted = () => new DOMException('Análise cancelada.', 'AbortError');

function startWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('../workers/planilha.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

async function run<T>(
  prepare: () => Promise<{ request: AnalysisRequest; transfer: Transferable[] }>,
  fallback: (progress: (done: number, total: number) => void) => Promise<T>,
  { onProgress, signal }: Options,
): Promise<T> {
  if (signal?.aborted) throw aborted();
  const progress = (done: number, total: number) => {
    if (signal?.aborted) throw aborted();
    onProgress?.({ done, total });
  };
  const runHere = () => fallback(progress);

  const worker = startWorker();
  if (!worker) return runHere();

  const { request, transfer } = await prepare();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => finish(() => reject(aborted()));
    signal?.addEventListener('abort', onAbort);
    worker.onmessage = (event: MessageEvent<AnalysisResponse>) => {
      const msg = event.data;
      // Ignora mensagens que não são do protocolo (ex.: de bibliotecas carregadas no worker)
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'progress') onProgress?.({ done: msg.done, total: msg.total });
      else if (msg.type === 'done') finish(() => resolve(msg.result as T));
      else if (msg.type === 'error') finish(() => reject(new Error(msg.message)));
    };
    // O worker não carregou (ex.: navegador sem suporte): executa na própria página
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() => { runHere().then(resolve, reject); });
    };
    worker.postMessage(request, transfer);
  });
}

export function analyzeProfessionalsSheet(file: File, lookups: LookupItem[], options: Options = {}): Promise<ParseResult> {
  return run(
    async () => {
      const buffer = await file.arrayBuffer();
      return { request: { kind: 'profissionais', buffer, lookups }, transfer: [buffer] };
    },
    async (progress) => parseWorkbook(await file.arrayBuffer(), lookups, progress),
    options,
  );
}

export function analyzeInstitutionsSheet(file: File, ufCode: number | null, options: Options = {}): Promise<InstitutionParseResult> {
  return run(
    async () => {
      const buffer = await file.arrayBuffer();
      return { request: { kind: 'instituicoes', buffer, ufCode }, transfer: [buffer] };
    },
    async (progress) => parseInstitutionWorkbook(await file.arrayBuffer(), ufCode, progress),
    options,
  );
}

/** Gera o XLSX de inconsistências (linha, coluna e problema) */
export async function buildInconsistencyFile(items: Inconsistency[], title: string, options: Options = {}): Promise<Blob> {
  const buffer = await run<ArrayBuffer>(
    async () => ({ request: { kind: 'inconsistencias', items, title }, transfer: [] }),
    () => buildInconsistencyXlsx(items, title),
    options,
  );
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
