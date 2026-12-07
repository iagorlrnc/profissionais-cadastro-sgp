import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Building2, ChevronsLeft, ChevronsRight, Database, FileDown, FileUp, FileText, History, LayoutDashboard,
  Link2, LogOut, Menu, Settings, ShieldCheck, UserPlus, Users, X, type LucideIcon,
} from 'lucide-react';
import { BrandMark } from './Brand';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { useSettings } from '@/hooks/useSettings';
import { cn } from '@/utils/cn';
import type { Role } from '@/types';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  roles?: Role[];
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Principal',
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/profissionais', label: 'Profissionais', icon: Users, end: true },
      { to: '/admin/profissionais/novo', label: 'Cadastrar profissional', icon: UserPlus },
    ],
  },
  {
    section: 'Gerenciamento',
    items: [
      { to: '/admin/vinculos', label: 'Vínculos profissionais', icon: Link2 },
      { to: '/admin/instituicoes', label: 'Instituições / Lotações', icon: Building2 },
      { to: '/admin/importacao', label: 'Importação de planilhas', icon: FileUp },
      { to: '/admin/exportacao', label: 'Exportação de dados', icon: FileDown },
    ],
  },
  {
    section: 'Relatórios',
    items: [
      { to: '/admin/relatorios', label: 'Relatórios gerais', icon: FileText },
      { to: '/admin/estatisticas', label: 'Estatísticas', icon: BarChart3 },
      { to: '/admin/historico', label: 'Histórico de alterações', icon: History },
    ],
  },
  {
    section: 'Sistema',
    items: [
      { to: '/admin/usuarios', label: 'Usuários e permissões', icon: ShieldCheck, roles: ['admin'] },
      { to: '/admin/tabelas', label: 'Tabelas auxiliares', icon: Database, roles: ['admin'] },
      { to: '/admin/configuracoes', label: 'Configurações', icon: Settings, roles: ['admin'] },
    ],
  },
];

const COLLAPSE_KEY = 'sgp:sidebar-collapsed';

export function AdminLayout() {
  const { profile, role, signOut } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);

  const logout = async () => {
    await signOut();
    navigate('/admin/login', { replace: true });
  };

  const sidebar = (isMobile: boolean) => {
    const narrow = collapsed && !isMobile;
    return (
      <div className="flex h-full flex-col bg-brand-900 text-brand-100">
        <div className={cn('flex h-16 shrink-0 items-center gap-3 border-b border-white/10', narrow ? 'justify-center px-2' : 'px-4')}>
          <BrandMark className="bg-white/10" />
          {!narrow && (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-white">SGP Profissionais</p>
              <p className="truncate text-[11px] text-brand-300">{settings.org_name}</p>
            </div>
          )}
          {isMobile && (
            <button className="ml-auto rounded p-1 text-brand-200 hover:bg-white/10" onClick={() => setMobileOpen(false)} aria-label="Fechar menu">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-4" aria-label="Menu principal">
          {NAV.map((group) => {
            const items = group.items.filter((i) => !i.roles || (role && i.roles.includes(role)));
            if (!items.length) return null;
            return (
              <div key={group.section} className="mb-5">
                {!narrow ? (
                  <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-brand-400 uppercase">{group.section}</p>
                ) : (
                  <div className="mx-3 mb-2 border-t border-white/10" />
                )}
                <ul className="flex flex-col gap-0.5">
                  {items.map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        title={narrow ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            'group flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                            narrow && 'justify-center px-2',
                            isActive ? 'bg-white/12 font-medium text-white shadow-[inset_2px_0_0_0_#8fb4d8]' : 'text-brand-200 hover:bg-white/6 hover:text-white',
                          )
                        }
                      >
                        <item.icon className="h-4.5 w-4.5 shrink-0" aria-hidden />
                        {!narrow && <span className="truncate">{item.label}</span>}
                      </NavLink>
                    </li>
                  ))}
                  {group.section === 'Sistema' && (
                    <li>
                      <button
                        type="button"
                        onClick={logout}
                        title={narrow ? 'Sair' : undefined}
                        className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-brand-200 transition-colors hover:bg-white/6 hover:text-white', narrow && 'justify-center px-2')}
                      >
                        <LogOut className="h-4.5 w-4.5 shrink-0" aria-hidden />
                        {!narrow && 'Sair'}
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </nav>
        {!isMobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex h-11 shrink-0 items-center justify-center gap-2 border-t border-white/10 text-xs text-brand-300 hover:bg-white/5 hover:text-white"
            aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Recolher menu</>}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen">
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block', collapsed ? 'w-[68px]' : 'w-64')}>{sidebar(false)}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-72 animate-slide-up">{sidebar(true)}</aside>
        </div>
      )}

      <div className={cn('flex min-w-0 flex-1 flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-[68px]' : 'lg:pl-64')}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          <p className="hidden text-sm text-slate-500 sm:block">Cadastro e gestão de profissionais da educação</p>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right leading-tight">
              <p className="max-w-48 truncate text-sm font-medium text-slate-800">{profile?.full_name}</p>
              <p className="text-xs text-slate-500">{role === 'admin' ? 'Administrador' : 'Operador'}</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800" aria-hidden>
              {profile?.full_name?.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()}
            </div>
            <button onClick={logout} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Sair" aria-label="Sair">
              <LogOut className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
