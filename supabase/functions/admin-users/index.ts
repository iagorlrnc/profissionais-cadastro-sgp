// Edge Function: gerenciamento de usuários administrativos.
// Usa a chave service_role SOMENTE no servidor (variável de ambiente do Supabase).
// Toda chamada é validada: o solicitante precisa ser administrador ativo (da rede) ou superadmin,
// com sessão verificada em dois fatores (aal2 — exigido pelas funções is_admin/is_superadmin).
// As gravações em admin_users usam o JWT do solicitante, então a RLS garante que o administrador de
// uma rede só cria/remove usuários da própria rede e que apenas o superadmin cria superadmins.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsConfigured, corsHeaders, isAllowedOrigin, jsonResponse, safeRedirect } from '../_shared/cors.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => jsonResponse(req, body, status);
  const origin = req.headers.get('Origin');
  if (!corsConfigured) {
    console.error('admin-users: variável ALLOWED_ORIGINS não configurada');
    return json({ error: 'Serviço indisponível: configuração incompleta.' }, 503);
  }
  if (origin && !isAllowedOrigin(origin)) return json({ error: 'Origem não permitida.' }, 403);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+$/.test(authHeader)) return json({ error: 'Sessão inválida. Entre novamente.' }, 401);

  // Cliente com o JWT do solicitante: respeita RLS e registra a auditoria em nome dele
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: caller, error: callerError } = await userClient.auth.getUser();
  if (callerError || !caller.user) return json({ error: 'Sessão inválida. Entre novamente.' }, 401);

  const { data: isAdmin, error: roleError } = await userClient.rpc('is_admin');
  if (roleError || isAdmin !== true) {
    return json({ error: 'Apenas administradores com verificação em duas etapas podem gerenciar usuários.' }, 403);
  }
  const { data: isSuperadmin } = await userClient.rpc('is_superadmin');
  const { data: callerNetwork } = await userClient.rpc('current_network_id');

  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 10_000) return json({ error: 'Requisição muito grande.' }, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
  } catch {
    return json({ error: 'Requisição inválida.' }, 400);
  }

  const action = String(body.action ?? '');

  if (action === 'create') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const role = String(body.role ?? '');
    const password = body.password ? String(body.password) : '';
    const redirectTo = safeRedirect(body.redirect_to);

    if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: 'E-mail inválido.' }, 400);
    if (fullName.length < 2 || fullName.length > 150) return json({ error: 'Informe o nome completo.' }, 400);
    if (!['admin', 'operador', 'superadmin'].includes(role)) return json({ error: 'Perfil inválido.' }, 400);
    if (role === 'superadmin' && isSuperadmin !== true) return json({ error: 'Apenas o superadministrador cria superadministradores.' }, 403);
    // Rede do novo usuário: escolhida pelo superadmin; nas redes, sempre a do próprio administrador
    const networkId = role === 'superadmin' ? null : isSuperadmin === true ? String(body.network_id ?? '') : String(callerNetwork ?? '');
    if (role !== 'superadmin' && !UUID_RE.test(networkId ?? '')) return json({ error: 'Selecione a rede de ensino do usuário.' }, 400);
    if (password && (password.length < 10 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
      return json({ error: 'A senha deve ter de 10 a 72 caracteres, com letras e números.' }, 400);
    }
    if (!password && !redirectTo) return json({ error: 'Endereço de retorno do convite inválido.' }, 400);

    let userId: string | undefined;
    if (password) {
      const { data, error } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return json({ error: 'Já existe um usuário com este e-mail.' }, 400);
        if (/password/i.test(error.message)) return json({ error: 'A senha não atende à política de segurança (evite senhas comuns ou vazadas).' }, 400);
        console.error('admin-users create:', error.status, error.code);
        return json({ error: 'Não foi possível criar o usuário.' }, 400);
      }
      userId = data.user?.id;
    } else {
      const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, { redirectTo, data: { full_name: fullName } });
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return json({ error: 'Já existe um usuário com este e-mail.' }, 400);
        console.error('admin-users invite:', error.status, error.code);
        return json({ error: 'Não foi possível enviar o convite.' }, 400);
      }
      userId = data.user?.id;
    }
    if (!userId) return json({ error: 'Não foi possível criar o usuário.' }, 500);

    const { error: profileError } = await userClient
      .from('admin_users')
      .insert({ user_id: userId, full_name: fullName, email, role, network_id: networkId, created_by: caller.user.id });
    if (profileError) {
      await adminClient.auth.admin.deleteUser(userId);
      return json({ error: 'Não foi possível registrar o perfil de acesso.' }, 400);
    }
    return json({ ok: true, user_id: userId, invited: !password });
  }

  if (action === 'delete' || action === 'reset_mfa') {
    const userId = String(body.user_id ?? '');
    if (!UUID_RE.test(userId)) return json({ error: 'Usuário não informado.' }, 400);
    if (userId === caller.user.id) {
      return json({ error: action === 'delete' ? 'Você não pode remover a própria conta.' : 'Peça a outro administrador para redefinir a sua verificação em duas etapas.' }, 400);
    }

    if (action === 'reset_mfa') {
      // O usuário precisa estar visível para o solicitante pela RLS (mesma rede ou superadmin)
      const { data: target } = await userClient.from('admin_users').select('user_id, role').eq('user_id', userId).maybeSingle();
      if (!target) return json({ error: 'Usuário não encontrado nesta rede.' }, 404);
      if (target.role === 'superadmin' && isSuperadmin !== true) return json({ error: 'Apenas o superadministrador redefine outro superadministrador.' }, 403);
      const { data: factors, error: listError } = await adminClient.auth.admin.mfa.listFactors({ userId });
      if (listError) {
        console.error('admin-users listFactors:', listError.status, listError.code);
        return json({ error: 'Não foi possível redefinir a verificação em duas etapas.' }, 400);
      }
      for (const f of factors?.factors ?? []) {
        const { error } = await adminClient.auth.admin.mfa.deleteFactor({ id: f.id, userId });
        if (error) {
          console.error('admin-users deleteFactor:', error.status, error.code);
          return json({ error: 'Não foi possível redefinir a verificação em duas etapas.' }, 400);
        }
      }
      await userClient.rpc('log_event', { p_action: 'mfa_reset', p_summary: `Verificação em duas etapas redefinida (usuário ${userId})` });
      return json({ ok: true, removed: factors?.factors?.length ?? 0 });
    }

    // Remove o perfil primeiro (aplica as proteções e registra a auditoria)
    const { data: removed, error: delProfile } = await userClient.from('admin_users').delete().eq('user_id', userId).select('user_id');
    if (delProfile) {
      const known = /superadministrador|administrador ativo/i.test(delProfile.message);
      return json({ error: known ? delProfile.message : 'Não foi possível remover o perfil de acesso.' }, 400);
    }
    // Sem linha removida = usuário de outra rede (RLS) ou inexistente: a conta não é tocada
    if (!removed?.length) return json({ error: 'Usuário não encontrado nesta rede.' }, 404);
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (error) {
      console.error('admin-users deleteUser:', error.status, error.code);
      return json({ error: 'O perfil foi removido, mas não foi possível excluir a conta de acesso.' }, 400);
    }
    return json({ ok: true });
  }

  return json({ error: 'Ação desconhecida.' }, 400);
});
