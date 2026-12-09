import type { Metadata } from 'next';
import { headers } from 'next/headers';
import ClientApp from '@/ClientApp';
import { portalLabel, resolvePortal } from '@/lib/portal';

// O portal depende do subdomínio de cada requisição
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug?: string[] }> };

async function currentPortal(params: Props['params']) {
  const [h, { slug }] = await Promise.all([headers(), params]);
  return resolvePortal(h.get('x-forwarded-host') ?? h.get('host'), undefined, slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const portal = await currentPortal(params);
  const label = portalLabel(portal);
  return { title: label ? `${label} · SGP Profissionais da Educação` : 'SGP Profissionais da Educação' };
}

export default async function Page({ params }: Props) {
  return <ClientApp portal={await currentPortal(params)} />;
}
