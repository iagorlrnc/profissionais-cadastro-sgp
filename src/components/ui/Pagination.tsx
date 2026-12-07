import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';
import { formatNumber } from '@/utils/format';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600 sm:flex-row">
      <p>
        Exibindo <strong className="font-medium text-slate-800">{formatNumber(from)}–{formatNumber(to)}</strong> de{' '}
        <strong className="font-medium text-slate-800">{formatNumber(total)}</strong>
      </p>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <label className="flex items-center gap-2 text-xs text-slate-500">
            Por página
            <select className="input-base h-8 w-auto py-0 text-xs" value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))}>
              {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <Button variant="secondary" size="icon" onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Página anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="min-w-20 text-center text-xs">Página {page} de {pages}</span>
        <Button variant="secondary" size="icon" onClick={() => onPageChange(page + 1)} disabled={page >= pages} aria-label="Próxima página">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
