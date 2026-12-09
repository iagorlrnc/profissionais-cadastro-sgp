import { supabase } from '@/integrations/supabase/client';
import type { AuditAction, AuditLog } from '@/types';

export interface AuditQuery {
  action?: AuditAction | '';
  user?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

/** Histórico lido pela função do banco: exige superadmin e oculta os dados pessoais dos cadastros */
export async function fetchAuditLogs(q: AuditQuery) {
  const { data, error } = await supabase.rpc('audit_log_page', {
    p_action: q.action || null,
    p_user: q.user?.trim() || null,
    p_from: q.from || null,
    p_to: q.to || null,
    p_offset: (q.page - 1) * q.pageSize,
    p_limit: q.pageSize,
  });
  if (error) throw error;
  const res = (data ?? { rows: [], total: 0 }) as { rows: AuditLog[]; total: number };
  return { rows: res.rows ?? [], total: Number(res.total ?? 0) };
}
