import type { ReactNode } from 'react';
import { BrandMark } from './Brand';
import { useSettings } from '@/hooks/useSettings';
import { portalUrl } from '@/lib/portal';

export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const { settings } = useSettings();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="h-11 w-11" />
          <p className="mt-3 text-sm font-semibold text-slate-900">{settings.org_name}</p>
          <p className="text-xs text-slate-500">Painel administrativo · Profissionais da Educação</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-7 shadow-card">
          <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
          {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">
          <a href={portalUrl('inicio')} className="hover:text-brand-700">Ir para o formulário público de cadastro</a>
        </p>
      </div>
    </div>
  );
}
