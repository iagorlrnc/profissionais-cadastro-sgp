// Edge Function: retenção das planilhas importadas (bucket privado "importacoes").
// Remove a planilha enviada e a de inconsistências das importações mais antigas que o prazo
// (IMPORT_FILES_RETENTION_DAYS, padrão 365 dias) e registra a remoção no histórico.
//
// Quem pode chamar:
//   * o agendamento diário (Supabase Cron), com o cabeçalho  x-cron-secret: <CRON_SECRET>;
//   * o superadministrador logado com verificação em duas etapas (aal2).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, isAllowedOrigin, jsonResponse } from '../_shared/cors.ts';

const BATCH = 200;

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => jsonResponse(req, body, status);
  const origin = req.headers.get('Origin');
  if (origin && !isAllowedOrigin(origin)) return json({ error: 'Origem não permitida.' }, 403);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';
  const days = Math.max(30, Number.parseInt(Deno.env.get('IMPORT_FILES_RETENTION_DAYS') ?? '365', 10) || 365);

  let authorized = sameSecret(req.headers.get('x-cron-secret') ?? '', cronSecret);
  if (!authorized) {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (/^Bearer\s+\S+$/.test(authHeader)) {
      const userClient = createClient(url, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await userClient.rpc('is_superadmin');
      authorized = data === true;
    }
  }
  if (!authorized) return json({ error: 'Acesso não autorizado.' }, 403);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  let removed = 0;

  for (;;) {
    const { data: rows, error } = await admin
      .from('import_history')
      .select('id, file_path, inconsistencias_path')
      .lt('created_at', cutoff)
      .or('file_path.not.is.null,inconsistencias_path.not.is.null')
      .order('created_at')
      .limit(BATCH);
    if (error) {
      console.error('purge-import-files select:', error.code);
      return json({ error: 'Não foi possível consultar as importações.' }, 500);
    }
    if (!rows?.length) break;

    const paths = rows.flatMap((r) => [r.file_path, r.inconsistencias_path]).filter((p): p is string => !!p);
    const { error: rmError } = await admin.storage.from('importacoes').remove(paths);
    if (rmError) {
      console.error('purge-import-files remove:', rmError.message);
      return json({ error: 'Não foi possível remover os arquivos.', removed }, 500);
    }
    const { data: n, error: markError } = await admin.rpc('mark_import_files_purged', { p_ids: rows.map((r) => r.id) });
    if (markError) {
      console.error('purge-import-files mark:', markError.code);
      return json({ error: 'Arquivos removidos, mas o histórico não foi atualizado.', removed }, 500);
    }
    removed += Number(n ?? 0);
    if (rows.length < BATCH) break;
  }

  return json({ ok: true, retention_days: days, imports: removed });
});
