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
  /** Sessão confirmada com o segundo fator (aal2): exigida pelo banco para qualquer dado do painel */
  mfaVerified: boolean;
  /** Atualiza o nível de verificação após cadastrar/confirmar o segundo fator */
  refreshMfa: () => Promise<void>;
  recovering: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Última atividade no painel (para encerrar sessões inativas) */
const ACTIVITY_KEY = 'sgp.lastActivity';
const IDLE_LIMIT = 30 * 60 * 1000;
const touchActivity = () => localStorage.setItem(ACTIVITY_KEY, String(Date.now()));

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
  const [aal, setAal] = useState<string | null>(null);

  // Em caso de falha, a sessão fica como não verificada (o banco também não libera dados sem aal2)
  const readAal = useCallback(async () => {
    try {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      setAal(data?.currentLevel ?? null);
    } catch {
      setAal(null);
    }
  }, []);

  const applySession = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setProfile(null);
      setAal(null);
      setLoading(false);
      return;
    }
    try {
      await readAal();
      setProfile(await loadProfile(s.user.id));
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [loadProfile, readAal]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) void applySession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Login, convite ou link de redefinição: começa uma nova contagem de inatividade
      if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY' || event === 'MFA_CHALLENGE_VERIFIED') touchActivity();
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
    touchActivity();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const p = await fetchProfile(data.user.id);
    if (!p || !allowedIn(portal, p.role)) {
      await supabase.auth.signOut();
      throw new Error(p ? wrongPortalMessage(portal, p.role)
        : 'Este usuário não possui acesso ao painel administrativo. Procure o administrador do sistema.');
    }
    setProfile(p);
    // O acesso é registrado no histórico depois da verificação em duas etapas (tela /verificacao)
  }, [portal]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
    setAal(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshMfa = useCallback(async () => {
    await readAal();
  }, [readAal]);

  // Sessão inativa por 30 minutos é encerrada (computadores compartilhados nas secretarias e escolas)
  useEffect(() => {
    if (!session) return;
    const idle = () => {
      const t = Number(localStorage.getItem(ACTIVITY_KEY) ?? 0);
      return !t || Date.now() - t > IDLE_LIMIT;
    };
    if (idle()) {
      void signOut();
      return;
    }
    let throttle = 0;
    const onActivity = () => {
      if (Date.now() - throttle > 15_000) { throttle = Date.now(); touchActivity(); }
    };
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = window.setInterval(() => { if (idle()) void signOut(); }, 60_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [session, signOut]);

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
      mfaVerified: aal === 'aal2',
      refreshMfa,
      recovering,
      signIn,
      signOut,
      refreshProfile,
    }),
    [session, profile, loading, aal, recovering, signIn, signOut, refreshProfile, refreshMfa],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
