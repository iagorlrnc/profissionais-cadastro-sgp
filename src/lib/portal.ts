/**
 * Portais da plataforma:
 *
 * Em domínio próprio ou localhost (subdomínio):
 *   sgp.<domínio>        → painel do superadmin (MEC), todas as redes
 *   consultor.<domínio>  → painel administrativo das redes (cada usuário vê só a própria rede)
 *   <uf>.<domínio>       → formulário público da rede do estado (to, ma, sp...)
 *   <domínio>            → página inicial com as redes disponíveis
 *
 * Em hosts sem subdomínio curinga (*.vercel.app), o portal é escolhido pelo primeiro segmento do caminho:
 *   /                    → página inicial com as redes disponíveis
 *   /<uf>                → formulário público da rede do estado (/to, /ma, /sp...)
 *   /consultor           → painel administrativo das redes
 *   /sgp                 → painel do superadmin
 */
export type Portal =
  | { kind: 'superadmin'; basePath?: string }
  | { kind: 'consultor'; basePath?: string }
  | { kind: 'rede'; sigla: string; basePath?: string }
  | { kind: 'inicio'; basePath?: string }
  | { kind: 'desconhecido'; host: string };

export type PortalTarget = 'superadmin' | 'consultor' | 'inicio' | { sigla: string };

export const SUPERADMIN_SUBDOMAIN = 'sgp';
export const CONSULTOR_SUBDOMAIN = 'consultor';

const UF_SIGLA_RE = /^[a-z]{2}$/;
const VERCEL_HOST_RE = /^[a-z0-9-]+\.vercel\.app$/;

export function rootDomain(): string {
  return (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
}

/** Hosts *.vercel.app não suportam subdomínios livres e usam caminhos (/sgp, /consultor, /<uf>) */
export function isPathHosted(rawHost?: string | null): boolean {
  const host = String(rawHost ?? (typeof window !== 'undefined' ? window.location.hostname : ''))
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  return VERCEL_HOST_RE.test(host);
}

function fromLabel(label: string, host: string): Portal {
  if (label === SUPERADMIN_SUBDOMAIN) return { kind: 'superadmin' };
  if (label === CONSULTOR_SUBDOMAIN) return { kind: 'consultor' };
  if (UF_SIGLA_RE.test(label)) return { kind: 'rede', sigla: label };
  return { kind: 'desconhecido', host };
}

function fromPath(slug: string[] | undefined, host: string): Portal {
  const first = (slug?.[0] ?? '').trim().toLowerCase();
  if (!first) {
    const fallback = (process.env.NEXT_PUBLIC_FALLBACK_PORTAL || '').trim().toLowerCase();
    if (fallback) return fallback === 'inicio' ? { kind: 'inicio' } : fromLabel(fallback, host);
    return { kind: 'inicio' };
  }
  if (first === SUPERADMIN_SUBDOMAIN) return { kind: 'superadmin', basePath: `/${SUPERADMIN_SUBDOMAIN}` };
  if (first === CONSULTOR_SUBDOMAIN) return { kind: 'consultor', basePath: `/${CONSULTOR_SUBDOMAIN}` };
  if (UF_SIGLA_RE.test(first) && first in UF_NOMES) return { kind: 'rede', sigla: first, basePath: `/${first}` };
  return { kind: 'inicio' };
}

export function resolvePortal(rawHost: string | null | undefined, root = rootDomain(), slug?: string[]): Portal {
  const host = String(rawHost ?? '').trim().toLowerCase().replace(/:\d+$/, '');
  if (!host) return { kind: 'desconhecido', host };
  if (isPathHosted(host)) return fromPath(slug, host);
  if (host === root || host === `www.${root}`) return { kind: 'inicio' };
  if (host.endsWith(`.${root}`)) {
    const sub = host.slice(0, -(root.length + 1));
    return sub.includes('.') ? { kind: 'desconhecido', host } : fromLabel(sub, host);
  }
  const fallback = (process.env.NEXT_PUBLIC_FALLBACK_PORTAL || '').trim().toLowerCase();
  if (fallback) return fallback === 'inicio' ? { kind: 'inicio' } : fromLabel(fallback, host);
  return { kind: 'desconhecido', host };
}

function targetLabel(target: PortalTarget): string {
  return target === 'superadmin' ? SUPERADMIN_SUBDOMAIN
    : target === 'consultor' ? CONSULTOR_SUBDOMAIN
    : target === 'inicio' ? ''
    : target.sigla.toLowerCase();
}

function joinPathPortal(origin: string, label: string, path: string): string {
  const base = label ? `/${label}` : '';
  if (!path || path === '/') return `${origin}${base || '/'}`;
  return `${origin}${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Endereço de outro portal, mantendo protocolo e porta do endereço atual */
export function portalUrl(target: PortalTarget, path = '/'): string {
  const label = targetLabel(target);
  if (typeof window !== 'undefined' && isPathHosted(window.location.hostname)) {
    return joinPathPortal(window.location.origin, label, path);
  }
  const root = rootDomain();
  if (isPathHosted(root)) {
    return joinPathPortal(`https://${root}`, label, path);
  }
  const host = label ? `${label}.${root}` : root;
  if (typeof window === 'undefined') return `https://${host}${path}`;
  const { protocol, port } = window.location;
  return `${protocol}//${host}${port ? `:${port}` : ''}${path}`;
}

/** Endereço legível exibido na interface (ex.: to.dominio.com ou app.vercel.app/to) */
export function portalAddress(target: PortalTarget): string {
  const label = targetLabel(target);
  const host = typeof window !== 'undefined' && isPathHosted(window.location.hostname)
    ? window.location.host
    : rootDomain();
  if (isPathHosted(host)) return label ? `${host}/${label}` : host;
  return label ? `${label}.${host}` : host;
}

/** Nome das 27 unidades da federação (IBGE), usado no título da aba dos formulários */
export const UF_NOMES: Record<string, string> = {
  ac: 'Acre', al: 'Alagoas', ap: 'Amapá', am: 'Amazonas', ba: 'Bahia', ce: 'Ceará', df: 'Distrito Federal',
  es: 'Espírito Santo', go: 'Goiás', ma: 'Maranhão', mt: 'Mato Grosso', ms: 'Mato Grosso do Sul',
  mg: 'Minas Gerais', pa: 'Pará', pb: 'Paraíba', pr: 'Paraná', pe: 'Pernambuco', pi: 'Piauí',
  rj: 'Rio de Janeiro', rn: 'Rio Grande do Norte', rs: 'Rio Grande do Sul', ro: 'Rondônia', rr: 'Roraima',
  sc: 'Santa Catarina', sp: 'São Paulo', se: 'Sergipe', to: 'Tocantins',
};

/** Nome do portal exibido na aba do navegador, antes de "SGP Profissionais da Educação" */
export const portalLabel = (p: Portal) =>
  p.kind === 'superadmin' ? 'Painel do Administrador'
  : p.kind === 'consultor' ? 'Painel do Consultor'
  : p.kind === 'rede' ? (UF_NOMES[p.sigla.toLowerCase()] ?? p.sigla.toUpperCase())
  : null;
