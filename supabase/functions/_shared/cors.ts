// CORS das Edge Functions: só as origens da plataforma.
// ALLOWED_ORIGINS (obrigatória): lista separada por vírgulas. Aceita curinga de subdomínio:
//   https://sgp.dominio.gov.br,https://consultor.dominio.gov.br,https://*.dominio.gov.br
// Sem a variável, nenhuma origem é aceita (falha fechada).

const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',').map((o) => o.trim().replace(/\/+$/, '')).filter((o) => o && o !== '*');

function matches(origin: string, pattern: string) {
  if (!pattern.includes('*')) return origin === pattern;
  const m = /^(https?):\/\/\*\.(.+)$/.exec(pattern);
  if (!m) return false;
  try {
    const u = new URL(origin);
    return u.protocol === `${m[1]}:` && u.hostname.endsWith(`.${m[2]}`) && u.port === '' && origin === u.origin;
  } catch {
    return false;
  }
}

export const corsConfigured = configured.length > 0;

/** A origem está entre as permitidas */
export function isAllowedOrigin(origin: string | null | undefined): origin is string {
  return !!origin && configured.some((p) => matches(origin, p));
}

/** Cabeçalhos CORS calculados para ESTA requisição (nada de estado global compartilhado) */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (isAllowedOrigin(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

export function jsonResponse(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** Endereço de retorno dos e-mails (convite/redefinição) só para as origens permitidas */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined;
  try {
    const u = new URL(value);
    if (!isAllowedOrigin(u.origin)) return undefined;
    return u.origin + u.pathname;
  } catch {
    return undefined;
  }
}
