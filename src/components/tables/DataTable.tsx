import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';

export interface Column<T> {
  key: string;
  header: string;
  /** Coluna do banco usada na ordenação; omitida = não ordenável */
  sortKey?: string;
  className?: string;
  render: (row: T) => ReactNode;
}

export interface SortState {
  column: string;
  ascending: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  sort?: SortState;
  onSortChange?: (s: SortState) => void;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  footer?: ReactNode;
}

export function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, sort, onSortChange, onRowClick, empty, footer }: DataTableProps<T>) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
            <tr>
              {columns.map((c) => {
                const active = sort?.column === c.sortKey;
                return (
                  <th key={c.key} scope="col" className={cn('px-4 py-2.5 whitespace-nowrap', c.className)} aria-sort={active ? (sort?.ascending ? 'ascending' : 'descending') : undefined}>
                    {c.sortKey && onSortChange ? (
                      <button
                        type="button"
                        className={cn('inline-flex items-center gap-1 hover:text-slate-800', active && 'text-slate-800')}
                        onClick={() => onSortChange({ column: c.sortKey!, ascending: active ? !sort?.ascending : true })}
                      >
                        {c.header}
                        {active ? (sort?.ascending ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />) : <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    {columns.map((c) => (
                      <td key={c.key} className="px-4 py-3"><Skeleton className="h-4 w-full max-w-40" /></td>
                    ))}
                  </tr>
                ))
              : rows?.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className={cn('transition-colors hover:bg-slate-50/80', onRowClick && 'cursor-pointer')}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {columns.map((c) => (
                      <td key={c.key} className={cn('px-4 py-3 align-middle text-slate-700', c.className)}>{c.render(row)}</td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {!loading && rows && rows.length === 0 && (empty ?? <EmptyState />)}
      {footer}
    </div>
  );
}
