import { Check } from 'lucide-react';
import { cn } from '@/utils/cn';

interface Step {
  id: string;
  title: string;
  subtitle?: string;
}

export function Stepper({ steps, current, onSelect, maxReached }: { steps: readonly Step[]; current: number; onSelect?: (i: number) => void; maxReached: number }) {
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 100;
  return (
    <nav aria-label="Etapas do cadastro">
      {/* Mobile: barra de progresso compacta */}
      <div className="sm:hidden">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Etapa {current + 1} de {steps.length}</span>
          <span className="font-medium text-slate-700">{steps[current].title}</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-slate-200">
          <div className="h-1.5 rounded-full bg-brand-700 transition-all" style={{ width: `${Math.max(pct, 6)}%` }} />
        </div>
      </div>

      <ol className="hidden items-start sm:flex">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const reachable = !!onSelect && i <= maxReached && i !== current;
          return (
            <li key={s.id} className="relative flex flex-1 flex-col items-center text-center">
              {i > 0 && <span className={cn('absolute top-4 right-1/2 h-0.5 w-full -translate-y-1/2', i <= current ? 'bg-brand-600' : 'bg-slate-200')} aria-hidden />}
              <button
                type="button"
                disabled={!reachable}
                onClick={() => reachable && onSelect?.(i)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-semibold transition-colors',
                  done && 'border-brand-700 bg-brand-700 text-white',
                  active && 'border-brand-700 bg-white text-brand-800 ring-4 ring-brand-100',
                  !done && !active && 'border-slate-300 bg-white text-slate-400',
                  reachable && 'cursor-pointer hover:border-brand-500',
                )}
              >
                {done ? <Check className="h-4 w-4" /> : i + 1}
              </button>
              <span className={cn('mt-2 text-xs font-medium', active ? 'text-slate-900' : 'text-slate-500')}>{s.title}</span>
              {s.subtitle && <span className="hidden text-[11px] text-slate-400 lg:block">{s.subtitle}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
