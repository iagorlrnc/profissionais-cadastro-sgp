import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { isSupabaseConfigured } from '@/integrations/supabase/client';
import { Spinner } from '@/components/ui/Spinner';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { ProtectedRoute, RoleRoute } from '@/routes/ProtectedRoute';

const RegistrationPage = lazy(() => import('@/pages/public/RegistrationPage'));
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/ResetPasswordPage'));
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

function NotConfigured() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-card">
        <Settings2 className="h-8 w-8 text-brand-700" />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">Configuração do Supabase pendente</h1>
        <p className="mt-2 text-sm text-slate-600">
          Defina <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_URL</code> e <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_ANON_KEY</code> no arquivo <code className="rounded bg-slate-100 px-1">.env.local</code> e reinicie a aplicação.
        </p>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-sm font-semibold text-brand-700">404</p>
      <h1 className="text-xl font-semibold text-slate-900">Página não encontrada</h1>
      <Link to="/" className="mt-3 text-sm font-medium text-brand-700 hover:underline">Voltar ao início</Link>
    </div>
  );
}

const adminOnly = (el: ReactNode) => <RoleRoute roles={['admin']}>{el}</RoleRoute>;

export default function App() {
  if (!isSupabaseConfigured) return <NotConfigured />;
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Spinner /></div>}>
      <Routes>
        <Route path="/" element={<RegistrationPage />} />
        <Route path="/cadastro" element={<RegistrationPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/admin/esqueci-senha" element={<ForgotPasswordPage />} />
        <Route path="/admin/redefinir-senha" element={<ResetPasswordPage />} />
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="profissionais" element={<ProfessionalsListPage />} />
          <Route path="profissionais/novo" element={<ProfessionalCreatePage />} />
          <Route path="profissionais/:id" element={<ProfessionalDetailPage />} />
          <Route path="profissionais/:id/editar" element={<ProfessionalEditPage />} />
          <Route path="vinculos" element={<LinksPage />} />
          <Route path="instituicoes" element={<InstitutionsPage />} />
          <Route path="importacao" element={<ImportPage />} />
          <Route path="exportacao" element={<ExportPage />} />
          <Route path="relatorios" element={<ReportsPage />} />
          <Route path="estatisticas" element={<StatisticsPage />} />
          <Route path="historico" element={<AuditPage />} />
          <Route path="usuarios" element={adminOnly(<UsersPage />)} />
          <Route path="tabelas" element={adminOnly(<LookupTablesPage />)} />
          <Route path="configuracoes" element={adminOnly(<SettingsPage />)} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
