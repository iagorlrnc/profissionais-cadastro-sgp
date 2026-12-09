import type { Metadata } from 'next';
import { headers } from 'next/headers';
import ClientApp from '@/ClientApp';
import { portalLabel, resolvePortal } from '@/lib/portal';

// O portal depende do subdomínio de cada requisição
export const dynamic = 'force-dynamic';

async function currentPortal() {
  const h = await headers();
  return resolvePortal(h.get('x-forwarded-host') ?? h.get('host'));
}

export async function generateMetadata(): Promise<Metadata> {
  const portal = await currentPortal();
  const label = portalLabel(portal);
  return { title: label ? `${label} · SGP Profissionais da Educação` : 'SGP Profissionais da Educação' };
}

export default async function Page() {
  return <ClientApp portal={await currentPortal()} />;
}
