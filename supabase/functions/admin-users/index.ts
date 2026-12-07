// Edge Function: gerenciamento de usuários administrativos.
// Usa a chave service_role SOMENTE no servidor (variável de ambiente do Supabase).
// Toda chamada é validada: o solicitante precisa ser administrador ativo.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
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
    if (!['admin', 'operador'].includes(role)) return json({ error: 'Perfil inválido.' }, 400);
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
      .insert({ user_id: userId, full_name: fullName, email, role, created_by: caller.user?.id ?? null });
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
    const { error: delProfile } = await userClient.from('admin_users').delete().eq('user_id', userId);
    if (delProfile) return json({ error: delProfile.message }, 400);
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: 'Ação desconhecida.' }, 400);
});
