// Edge Function: gerenciamento de usuários administrativos.
// Usa a chave service_role SOMENTE no servidor (variável de ambiente do Supabase).
// Toda chamada é validada: o solicitante precisa ser administrador ativo (da rede) ou superadmin.
// As gravações em admin_users usam o JWT do solicitante, então a RLS garante que o administrador de
// uma rede só cria/remove usuários da própria rede e que apenas o superadmin cria superadmins.
import { createClient } from 'npm:@supabase/supabase-js@2';

// ALLOWED_ORIGINS: lista separada por vírgulas (ex.: https://sgp.dominio.com,https://consultor.dominio.com)
const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? Deno.env.get('ALLOWED_ORIGIN') ?? '*')
  .split(',').map((o) => o.trim()).filter(Boolean);

function corsFor(req: Request) {
  const origin = req.headers.get('Origin') ?? '';
  const allow = allowedOrigins.includes('*') ? '*' : allowedOrigins.includes(origin) ? origin : allowedOrigins[0] ?? '';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

let corsHeaders: Record<string, string> = {};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  corsHeaders = corsFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  // Cliente com o JWT do solicitante: respeita RLS e registra a auditoria em nome dele
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const adminClient = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: isAdmin, error: roleError } = await userClient.rpc('is_admin');
  if (roleError || isAdmin !== true) return json({ error: 'Apenas administradores podem gerenciar usuários.' }, 403);

  const { data: caller } = await userClient.auth.getUser();
  const { data: isSuperadmin } = await userClient.rpc('is_superadmin');
  const { data: callerNetwork } = await userClient.rpc('current_network_id');

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Requisição inválida.' }, 400);
  }

  const action = String(body.action ?? '');

  if (action === 'create') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const role = String(body.role ?? '');
    const password = body.password ? String(body.password) : '';
    const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined;

    if (!EMAIL_RE.test(email)) return json({ error: 'E-mail inválido.' }, 400);
    if (fullName.length < 2 || fullName.length > 150) return json({ error: 'Informe o nome completo.' }, 400);
    if (!['admin', 'operador', 'superadmin'].includes(role)) return json({ error: 'Perfil inválido.' }, 400);
    if (role === 'superadmin' && isSuperadmin !== true) return json({ error: 'Apenas o superadministrador cria superadministradores.' }, 403);
    // Rede do novo usuário: escolhida pelo superadmin; nas redes, sempre a do próprio administrador
    const networkId = role === 'superadmin' ? null : isSuperadmin === true ? String(body.network_id ?? '') : String(callerNetwork ?? '');
    if (role !== 'superadmin' && !UUID_RE.test(networkId ?? '')) return json({ error: 'Selecione a rede de ensino do usuário.' }, 400);
    if (password && (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
      return json({ error: 'A senha deve ter ao menos 10 caracteres, com letras e números.' }, 400);
    }

    let userId: string | undefined;
    if (password) {
      const { data, error } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error) return json({ error: /already/i.test(error.message) ? 'Já existe um usuário com este e-mail.' : error.message }, 400);
      userId = data.user?.id;
    } else {
      const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, { redirectTo, data: { full_name: fullName } });
      if (error) return json({ error: /already/i.test(error.message) ? 'Já existe um usuário com este e-mail.' : error.message }, 400);
      userId = data.user?.id;
    }
    if (!userId) return json({ error: 'Não foi possível criar o usuário.' }, 500);

    const { error: profileError } = await userClient
      .from('admin_users')
      .insert({ user_id: userId, full_name: fullName, email, role, network_id: networkId, created_by: caller.user?.id ?? null });
    if (profileError) {
      await adminClient.auth.admin.deleteUser(userId);
      return json({ error: 'Não foi possível registrar o perfil de acesso.' }, 400);
    }
    return json({ ok: true, user_id: userId, invited: !password });
  }

  if (action === 'delete') {
    const userId = String(body.user_id ?? '');
    if (!userId) return json({ error: 'Usuário não informado.' }, 400);
    if (userId === caller.user?.id) return json({ error: 'Você não pode remover a própria conta.' }, 400);
    // Remove o perfil primeiro (aplica as proteções e registra a auditoria)
    const { data: removed, error: delProfile } = await userClient.from('admin_users').delete().eq('user_id', userId).select('user_id');
    if (delProfile) return json({ error: delProfile.message }, 400);
    // Sem linha removida = usuário de outra rede (RLS) ou inexistente: a conta não é tocada
    if (!removed?.length) return json({ error: 'Usuário não encontrado nesta rede.' }, 404);
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: 'Ação desconhecida.' }, 400);
});
