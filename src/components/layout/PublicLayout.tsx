import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from './Brand';
import { useSettings } from '@/hooks/useSettings';

export function PublicLayout({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark />
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">{settings.org_name}</p>
              <p className="text-xs text-slate-500">Cadastro de Profissionais da Educação</p>
            </div>
          </Link>
          <Link to="/admin" className="text-xs font-medium text-slate-500 hover:text-brand-700">Área restrita</Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-5 text-xs text-slate-500 sm:px-6">
          {settings.org_name} · Dados tratados conforme a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018).
        </div>
      </footer>
    </div>
  );
}
