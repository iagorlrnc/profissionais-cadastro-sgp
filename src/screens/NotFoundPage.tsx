import { Link, useLocation } from 'react-router-dom';
import { FileQuestion, Home } from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { portalUrl } from '@/lib/portal';

/** Conteúdo da página "não encontrada"; `home` é o destino do botão (início do site ou do painel) */
export function NotFoundContent({ home = '/', homeLabel = 'Voltar ao início' }: { home?: string; homeLabel?: string }) {
  const { pathname } = useLocation();
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center px-4 py-20 text-center sm:py-28">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700">
        <FileQuestion className="h-7 w-7" aria-hidden />
      </span>
      <p className="mt-6 text-sm font-semibold tracking-wide text-brand-700">Erro 404</p>
      <h1 className="mt-1 text-2xl font-semibold text-slate-900 sm:text-3xl">Página não encontrada</h1>
      <p className="mt-3 text-sm text-slate-600">
        O endereço <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{pathname}</code> não existe ou foi removido.
        Confira se foi digitado corretamente.
      </p>
      <Link
        to={home}
        replace
        className="mt-8 inline-flex h-11 items-center justify-center gap-2 rounded-md bg-brand-700 px-5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        <Home className="h-4 w-4" aria-hidden />
        {homeLabel}
      </Link>
    </section>
  );
}

export default function NotFoundPage({ unknownHost }: { unknownHost?: string }) {
  if (unknownHost !== undefined) {
    return (
      <PublicLayout>
        <section className="mx-auto flex max-w-lg flex-col items-center px-4 py-20 text-center sm:py-28">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <FileQuestion className="h-7 w-7" aria-hidden />
          </span>
          <h1 className="mt-6 text-2xl font-semibold text-slate-900">Endereço não reconhecido</h1>
          <p className="mt-3 text-sm text-slate-600">
            <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{unknownHost || 'este endereço'}</code> não corresponde a nenhuma rede de ensino ou painel da plataforma.
          </p>
          <a href={portalUrl('inicio')} className="mt-8 inline-flex h-11 items-center justify-center gap-2 rounded-md bg-brand-700 px-5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-800">
            <Home className="h-4 w-4" aria-hidden /> Ir para o início
          </a>
        </section>
      </PublicLayout>
    );
  }
  return (
    <PublicLayout>
      <NotFoundContent />
    </PublicLayout>
  );
}
