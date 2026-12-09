import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from './Brand';
import { useSettings } from '@/hooks/useSettings';
import { usePublicNetwork } from '@/hooks/usePortal';

export function PublicLayout({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const network = usePublicNetwork();
  // No subdomínio de uma rede, o cabeçalho mostra a rede; nos demais, o nome da plataforma
  const orgName = network.data?.nome ?? settings.org_name;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <BrandMark />
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">{orgName}</p>
              <p className="text-xs text-slate-500">Cadastro de Profissionais da Educação</p>
            </div>
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-5 text-xs text-slate-500 sm:px-6">
          {orgName} · Dados tratados conforme a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018).
        </div>
      </footer>
    </div>
  );
}
