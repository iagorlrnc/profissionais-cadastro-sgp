'use client';

import dynamic from 'next/dynamic';
import type { Portal } from '@/lib/portal';

// O painel e o formulário rodam apenas no navegador (sessão do Supabase, rascunhos, PDF e planilhas)
const SpaRoot = dynamic(() => import('./SpaRoot'), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center text-sm text-slate-500" role="status">
      Carregando…
    </div>
  ),
});

export default function ClientApp({ portal }: { portal: Portal }) {
  return <SpaRoot portal={portal} />;
}
