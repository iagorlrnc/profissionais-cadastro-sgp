/**
 * Portais da plataforma, identificados pelo subdomínio:
 *
 *   sgp.<domínio>        → painel do superadmin (MEC), todas as redes
 *   consultor.<domínio>  → painel administrativo das redes (cada usuário vê só a própria rede)
 *   <uf>.<domínio>       → formulário público da rede do estado (to, ma, sp...)
 *   <domínio>            → página inicial com as redes disponíveis
 *
 * Em produção <domínio> vem de NEXT_PUBLIC_ROOT_DOMAIN (ex.: dominio.com); em desenvolvimento é
 * "localhost" (sgp.localhost:3000, consultor.localhost:3000, to.localhost:3000).
 * Hosts fora do domínio (ex.: *.vercel.app antes do domínio próprio) usam NEXT_PUBLIC_FALLBACK_PORTAL
 * ("sgp", "consultor" ou a sigla de uma rede).
 */
export type Portal =
  | { kind: 'superadmin' }
  | { kind: 'consultor' }
  | { kind: 'rede'; sigla: string }
  | { kind: 'inicio' }
  | { kind: 'desconhecido'; host: string };

export const SUPERADMIN_SUBDOMAIN = 'sgp';
export const CONSULTOR_SUBDOMAIN = 'consultor';

const UF_SIGLA_RE = /^[a-z]{2}$/;

export function rootDomain(): string {
  return (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
}

function fromLabel(label: string, host: string): Portal {
  if (label === SUPERADMIN_SUBDOMAIN) return { kind: 'superadmin' };
  if (label === CONSULTOR_SUBDOMAIN) return { kind: 'consultor' };
  if (UF_SIGLA_RE.test(label)) return { kind: 'rede', sigla: label };
  return { kind: 'desconhecido', host };
}

export function resolvePortal(rawHost: string | null | undefined, root = rootDomain()): Portal {
  const host = String(rawHost ?? '').trim().toLowerCase().replace(/:\d+$/, '');
  if (!host) return { kind: 'desconhecido', host };
  if (host === root || host === `www.${root}`) return { kind: 'inicio' };
  if (host.endsWith(`.${root}`)) {
    const sub = host.slice(0, -(root.length + 1));
    return sub.includes('.') ? { kind: 'desconhecido', host } : fromLabel(sub, host);
  }
  const fallback = (process.env.NEXT_PUBLIC_FALLBACK_PORTAL || '').trim().toLowerCase();
  if (fallback) return fallback === 'inicio' ? { kind: 'inicio' } : fromLabel(fallback, host);
  return { kind: 'desconhecido', host };
}

/** Endereço de outro portal, mantendo protocolo e porta do endereço atual */
export function portalUrl(target: 'superadmin' | 'consultor' | 'inicio' | { sigla: string }, path = '/'): string {
  const label = target === 'superadmin' ? SUPERADMIN_SUBDOMAIN
    : target === 'consultor' ? CONSULTOR_SUBDOMAIN
    : target === 'inicio' ? ''
    : target.sigla.toLowerCase();
  const host = label ? `${label}.${rootDomain()}` : rootDomain();
  if (typeof window === 'undefined') return `https://${host}${path}`;
  const { protocol, port } = window.location;
  return `${protocol}//${host}${port ? `:${port}` : ''}${path}`;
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
