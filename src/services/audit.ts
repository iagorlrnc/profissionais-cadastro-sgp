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

export async function fetchAuditLogs(q: AuditQuery) {
  let query = supabase.from('audit_logs').select('*', { count: 'exact' });
  if (q.action) query = query.eq('action', q.action);
  if (q.user?.trim()) query = query.ilike('user_email', `%${q.user.trim().replace(/[%,()]/g, '')}%`);
  if (q.from) query = query.gte('created_at', q.from);
  if (q.to) {
    const d = new Date(`${q.to}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    query = query.lt('created_at', d.toISOString().slice(0, 10));
  }
  const from = (q.page - 1) * q.pageSize;
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, from + q.pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as AuditLog[], total: count ?? 0 };
}
