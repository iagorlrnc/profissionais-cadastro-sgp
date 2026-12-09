import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { isSupabaseConfigured } from '@/integrations/supabase/client';
import { Spinner } from '@/components/ui/Spinner';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { ProtectedRoute, RoleRoute } from '@/routes/ProtectedRoute';
import { usePortal } from '@/hooks/usePortal';
import NotFoundPage, { NotFoundContent } from '@/screens/NotFoundPage';

const RegistrationPage = lazy(() => import('@/screens/public/RegistrationPage'));
const HomePage = lazy(() => import('@/screens/public/HomePage'));
const LoginPage = lazy(() => import('@/screens/auth/LoginPage'));
const ForgotPasswordPage = lazy(() => import('@/screens/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/screens/auth/ResetPasswordPage'));
const MfaPage = lazy(() => import('@/screens/auth/MfaPage'));
const DashboardPage = lazy(() => import('@/modules/dashboard/DashboardPage'));
const ProfessionalsListPage = lazy(() => import('@/modules/professionals/ProfessionalsListPage'));
const ProfessionalCreatePage = lazy(() => import('@/modules/professionals/ProfessionalCreatePage'));
const ProfessionalEditPage = lazy(() => import('@/modules/professionals/ProfessionalEditPage'));
const ProfessionalDetailPage = lazy(() => import('@/modules/professionals/ProfessionalDetailPage'));
const LinksPage = lazy(() => import('@/modules/professional-links/LinksPage'));
const InstitutionsPage = lazy(() => import('@/modules/institutions/InstitutionsPage'));
const ImportPage = lazy(() => import('@/modules/imports/ImportPage'));
const ExportPage = lazy(() => import('@/modules/imports/ExportPage'));
const ReportsPage = lazy(() => import('@/modules/reports/ReportsPage'));
const StatisticsPage = lazy(() => import('@/modules/reports/StatisticsPage'));
const AuditPage = lazy(() => import('@/modules/reports/AuditPage'));
const UsersPage = lazy(() => import('@/modules/users/UsersPage'));
const LookupTablesPage = lazy(() => import('@/modules/settings/LookupTablesPage'));
const SettingsPage = lazy(() => import('@/modules/settings/SettingsPage'));
const NetworkSettingsPage = lazy(() => import('@/modules/settings/NetworkSettingsPage'));
const NetworksPage = lazy(() => import('@/modules/networks/NetworksPage'));

function NotConfigured() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-card">
        <Settings2 className="h-8 w-8 text-brand-700" />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">Configuração do Supabase pendente</h1>
        <p className="mt-2 text-sm text-slate-600">
          Defina <code className="rounded bg-slate-100 px-1">NEXT_PUBLIC_SUPABASE_URL</code> e <code className="rounded bg-slate-100 px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> no arquivo <code className="rounded bg-slate-100 px-1">.env.local</code> e reinicie a aplicação.
        </p>
      </div>
    </div>
  );
}

const fullPage = <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;
const only = (roles: ('superadmin' | 'admin' | 'operador')[], el: ReactNode) => <RoleRoute roles={roles}>{el}</RoleRoute>;

/** Painéis administrativos: consultor.* (rede do usuário) e sgp.* (superadmin, todas as redes) */
function PanelRoutes({ superadmin }: { superadmin: boolean }) {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/verificacao" element={<MfaPage />} />
      {/* Endereços antigos (/admin/...) continuam funcionando */}
      <Route path="/admin/*" element={<Navigate to="/" replace />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardPage />} />
        {/* Telas com nomes de profissionais e instituições: só no painel da rede (consultor).
            O superadmin vê indicadores agregados e exporta planilhas. */}
        {!superadmin && (
          <>
            <Route path="profissionais" element={<ProfessionalsListPage />} />
            <Route path="profissionais/novo" element={<ProfessionalCreatePage />} />
            <Route path="profissionais/:id" element={<ProfessionalDetailPage />} />
            <Route path="profissionais/:id/editar" element={<ProfessionalEditPage />} />
            <Route path="vinculos" element={<LinksPage />} />
            <Route path="instituicoes" element={<InstitutionsPage />} />
            <Route path="importacao" element={<ImportPage />} />
          </>
        )}
        <Route path="exportacao" element={<ExportPage />} />
        <Route path="relatorios" element={<ReportsPage />} />
        <Route path="estatisticas" element={<StatisticsPage />} />
        <Route path="usuarios" element={only(['admin', 'superadmin'], <UsersPage />)} />
        {superadmin ? (
          <>
            <Route path="redes" element={only(['superadmin'], <NetworksPage />)} />
            <Route path="historico" element={only(['superadmin'], <AuditPage />)} />
            <Route path="tabelas" element={only(['superadmin'], <LookupTablesPage />)} />
            <Route path="configuracoes" element={only(['superadmin'], <SettingsPage />)} />
          </>
        ) : (
          <Route path="configuracoes" element={only(['admin'], <NetworkSettingsPage />)} />
        )}
        <Route path="*" element={<NotFoundContent home="/" homeLabel="Voltar ao painel" />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  const portal = usePortal();
  if (!isSupabaseConfigured) return <NotConfigured />;

  return (
    <Suspense fallback={fullPage}>
      {portal.kind === 'superadmin' || portal.kind === 'consultor' ? (
        <PanelRoutes superadmin={portal.kind === 'superadmin'} />
      ) : portal.kind === 'rede' ? (
        <Routes>
          <Route path="/" element={<RegistrationPage />} />
          <Route path="/cadastro" element={<RegistrationPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      ) : portal.kind === 'inicio' ? (
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      ) : (
        <NotFoundPage unknownHost={portal.host} />
      )}
    </Suspense>
  );
}
