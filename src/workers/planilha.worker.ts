// Trabalho pesado com planilhas em segundo plano (Web Worker): leitura e validação do XLSX
// e geração da planilha de inconsistências, sem bloquear a tela.
// Não usa rede nem armazenamento; só devolve o resultado para a página.
import './setImmediate';
import { parseWorkbook } from '@/utils/spreadsheet';
import { parseInstitutionWorkbook } from '@/utils/institutionSheet';
import { buildInconsistencyXlsx } from '@/utils/inconsistencias';
import type { AnalysisRequest, AnalysisResponse } from '@/utils/analyzeSpreadsheet';

const ctx = self as unknown as {
  postMessage: (message: AnalysisResponse, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
};

ctx.onmessage = async (event) => {
  const req = event.data;
  const progress = (done: number, total: number) => ctx.postMessage({ type: 'progress', done, total });
  try {
    if (req.kind === 'inconsistencias') {
      const buffer = await buildInconsistencyXlsx(req.items, req.title);
      ctx.postMessage({ type: 'done', result: buffer }, [buffer]);
      return;
    }
    const result = req.kind === 'profissionais'
      ? await parseWorkbook(req.buffer, req.lookups, progress)
      : await parseInstitutionWorkbook(req.buffer, req.ufCode, progress);
    ctx.postMessage({ type: 'done', result });
  } catch (e) {
    ctx.postMessage({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao processar a planilha.' });
  }
};
