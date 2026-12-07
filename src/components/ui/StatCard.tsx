import type { ReactNode } from 'react';
import { Card } from './Card';
import { Skeleton } from './Spinner';
import { formatNumber } from '@/utils/format';

export function StatCard({ label, value, icon, hint, loading }: { label: string; value: number | undefined; icon: ReactNode; hint?: string; loading?: boolean }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
          {loading ? <Skeleton className="mt-2 h-7 w-20" /> : <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{formatNumber(value)}</p>}
          {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
        </div>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">{icon}</div>
      </div>
    </Card>
  );
}
