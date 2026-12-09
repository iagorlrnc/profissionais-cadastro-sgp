import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { AdminUser, Role } from '@/types';
import { usePortal } from '@/hooks/usePortal';
import { portalUrl, type Portal } from '@/lib/portal';

interface AuthContextValue {
  session: Session | null;
  profile: AdminUser | null;
  role: Role | null;
  /** Administrador da rede ou superadmin */
  isAdmin: boolean;
  isSuperadmin: boolean;
  /** Rede do usuário (null para o superadmin) */
  networkId: string | null;
  loading: boolean;
  /** Usuário autenticado no Supabase, mas sem perfil administrativo ativo */
  unauthorized: boolean;
  recovering: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Perfis aceitos em cada portal: o superadmin usa sgp.*; administradores e operadores das redes, consultor.* */
function allowedIn(portal: Portal, role: Role) {
  if (portal.kind === 'superadmin') return role === 'superadmin';
  if (portal.kind === 'consultor') return role === 'admin' || role === 'operador';
  return false;
}

function wrongPortalMessage(portal: Portal, role: Role) {
  const host = (target: 'superadmin' | 'consultor') => portalUrl(target, '');
  if (portal.kind === 'consultor' && role === 'superadmin') {
    return `Contas de superadministrador acessam o painel em ${host('superadmin')}.`;
  }
  if (portal.kind === 'superadmin') {
    return `Este painel é exclusivo do superadministrador. Administradores das redes acessam ${host('consultor')}.`;
  }
  return 'Este usuário não possui acesso a este painel.';
}

async function fetchProfile(userId: string): Promise<AdminUser | null> {
  const { data, error } = await supabase.from('admin_users').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const p = data as AdminUser | null;
  return p && p.active ? p : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const portal = usePortal();
  const loadProfile = useCallback(async (userId: string) => {
    const p = await fetchProfile(userId);
    return p && allowedIn(portal, p.role) ? p : null;
  }, [portal]);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);

  const applySession = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      setProfile(await loadProfile(s.user.id));
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [loadProfile]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) void applySession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') queryClient.clear();
      // Evita chamadas ao Supabase dentro do callback síncrono
      setTimeout(() => {
        if (active) void applySession(s);
      }, 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession, queryClient]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const p = await fetchProfile(data.user.id);
    if (!p || !allowedIn(portal, p.role)) {
      await supabase.auth.signOut();
      throw new Error(p ? wrongPortalMessage(portal, p.role)
        : 'Este usuário não possui acesso ao painel administrativo. Procure o administrador do sistema.');
    }
    setProfile(p);
    void supabase.rpc('log_event', { p_action: 'login', p_summary: portal.kind === 'superadmin' ? 'Acesso ao painel do superadministrador' : 'Acesso ao painel administrativo' });
  }, [portal]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshProfile = useCallback(async () => {
    if (session) setProfile(await loadProfile(session.user.id));
  }, [session, loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      role: profile?.role ?? null,
      isAdmin: profile?.role === 'admin' || profile?.role === 'superadmin',
      isSuperadmin: profile?.role === 'superadmin',
      networkId: profile?.network_id ?? null,
      loading,
      unauthorized: !!session && !profile && !loading,
      recovering,
      signIn,
      signOut,
      refreshProfile,
    }),
    [session, profile, loading, recovering, signIn, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
