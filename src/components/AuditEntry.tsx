import { useState } from 'react';
import { ChevronDown, FileDown, FileUp, KeyRound, LogIn, Pencil, Plus, Settings, Trash2 } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { FIELD_BY_COLUMN } from '@/schemas/fields';
import type { AuditAction, AuditLog } from '@/types';
import { formatDateTime } from '@/utils/format';
import { cn } from '@/utils/cn';

export const ACTION_META: Record<AuditAction, { label: string; tone: BadgeTone; icon: typeof Plus }> = {
  create: { label: 'Criação', tone: 'success', icon: Plus },
  update: { label: 'Alteração', tone: 'info', icon: Pencil },
  delete: { label: 'Exclusão', tone: 'danger', icon: Trash2 },
  import: { label: 'Importação', tone: 'brand', icon: FileUp },
  export: { label: 'Exportação', tone: 'brand', icon: FileDown },
  permission: { label: 'Permissões', tone: 'warning', icon: KeyRound },
  login: { label: 'Acesso', tone: 'neutral', icon: LogIn },
  settings: { label: 'Configuração', tone: 'warning', icon: Settings },
};

const HIDDEN = new Set(['id', 'professional_id', 'institution_id']);

function fmt(v: unknown) {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.join('; ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function labelOf(key: string) {
  const d = FIELD_BY_COLUMN[key];
  return d ? `${d.label} (${d.key})` : key;
}

/** Entidades cujos registros identificam profissionais ou instituições */
const IDENTIFYING = new Set(['professionals', 'professional_links', 'institutions']);

/** Remove o nome do profissional (": Nome") e o INEP ("(INEP ...)") do resumo */
function anonymousSummary(summary: string) {
  return summary.replace(/:s.*$/, '').replace(/s*(INEP[^)]*)/, '');
}

export function AuditEntry({ log, restricted = false }: { log: AuditLog; restricted?: boolean }) {
  const [open, setOpen] = useState(false);
  const hide = restricted && IDENTIFYING.has(log.entity);
  const meta = ACTION_META[log.action];
  const Icon = meta.icon;
  const keys = [...new Set([...Object.keys(log.old_data ?? {}), ...Object.keys(log.new_data ?? {})])].filter((k) => !HIDDEN.has(k));
  const hasDetails = keys.length > 0 && !hide;

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      <span className="absolute top-8 bottom-0 left-4 w-px bg-slate-200 last:hidden" aria-hidden />
      <div className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500">
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <p className="text-sm text-slate-800">{hide && log.summary ? anonymousSummary(log.summary) : (log.summary ?? log.entity)}</p>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          {formatDateTime(log.created_at)} · {log.user_email ?? (log.user_id ? 'Usuário removido' : 'Formulário público / sistema')}
        </p>
        {hasDetails && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline" aria-expanded={open}>
            {open ? 'Ocultar dados' : 'Ver dados'} <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
          </button>
        )}
        {open && (
          <div className="mt-2 overflow-x-auto rounded-md border border-slate-200">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Campo</th>
                  {log.old_data && <th className="px-3 py-2 font-medium">Dados anteriores</th>}
                  {log.new_data && <th className="px-3 py-2 font-medium">Dados atualizados</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {keys.map((k) => (
                  <tr key={k}>
                    <td className="px-3 py-1.5 text-slate-600">{labelOf(k)}</td>
                    {log.old_data && <td className="px-3 py-1.5 text-red-700/90">{fmt(log.old_data[k])}</td>}
                    {log.new_data && <td className="px-3 py-1.5 text-emerald-700">{fmt(log.new_data[k])}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </li>
  );
}
