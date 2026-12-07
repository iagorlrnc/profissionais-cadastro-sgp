import { cn } from '@/utils/cn';

/**
 * Ícone de carregamento: trilho circular + arco girando.
 * Usa a animação própria `.loading-spin` (index.css), que não é zerada pela regra de
 * "reduzir movimento" — nela o giro só fica mais lento, sem travar nem tremer.
 */
export function LoadingIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={cn('loading-spin h-5 w-5 shrink-0', className)}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Spinner({ className, label = 'Carregando…' }: { className?: string; label?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-2 py-10 text-sm text-slate-500', className)} role="status" aria-live="polite">
      <LoadingIcon className="text-brand-600" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-slate-200/70', className)} />;
}
