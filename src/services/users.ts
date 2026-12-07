import { supabase } from '@/integrations/supabase/client';
import type { AdminUser, Role } from '@/types';

export async function fetchAdminUsers(): Promise<AdminUser[]> {
  const { data, error } = await supabase.from('admin_users').select('*').order('full_name');
  if (error) throw error;
  return (data ?? []) as AdminUser[];
}

export async function updateAdminUser(userId: string, patch: { role?: Role; active?: boolean; full_name?: string }) {
  const { error, count } = await supabase.from('admin_users').update(patch, { count: 'exact' }).eq('user_id', userId);
  if (error) throw error;
  if (!count) throw new Error('Você não tem permissão para alterar este usuário.');
}

async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error) {
    // Mensagem retornada pela Edge Function
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const payload = (await ctx.json()) as { error?: string };
        if (payload?.error) throw new Error(payload.error);
      } catch (e) {
        if (e instanceof Error && e.message) throw e;
      }
    }
    throw new Error('Não foi possível contatar a função de gerenciamento de usuários. Verifique se a Edge Function “admin-users” foi publicada.');
  }
  return data as { ok: boolean; invited?: boolean };
}

export function createAdminUser(input: { email: string; full_name: string; role: Role; password?: string }) {
  return invoke({ action: 'create', ...input, redirect_to: `${window.location.origin}/admin/redefinir-senha` });
}

export function deleteAdminUser(userId: string) {
  return invoke({ action: 'delete', user_id: userId });
}

export async function sendPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/admin/redefinir-senha` });
  if (error) throw error;
}
