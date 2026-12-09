import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/States';
import type { Role } from '@/types';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, profile, loading, mfaVerified } = useAuth();
  const location = useLocation();
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner label="Verificando sessão…" /></div>;
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  // Verificação em duas etapas obrigatória: sem ela o banco não libera nenhum dado do painel
  if (!mfaVerified) return <Navigate to="/verificacao" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

export function RoleRoute({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { role } = useAuth();
  if (!role || !roles.includes(role)) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-5 w-5" />}
        title="Acesso restrito"
        description="Esta área está disponível apenas para administradores."
      />
    );
  }
  return <>{children}</>;
}
