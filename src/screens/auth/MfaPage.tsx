import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Smartphone } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { MfaCodeForm } from '@/components/auth/MfaCodeForm';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePortal } from '@/hooks/usePortal';

type Step =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'challenge'; factorId: string }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string };

/**
 * Verificação em duas etapas (obrigatória para todo o painel).
 * Sem fator cadastrado: cadastra o aplicativo autenticador (QR Code). Com fator: pede o código.
 */
export default function MfaPage() {
  const { session, profile, loading, mfaVerified, refreshMfa, signOut } = useAuth();
  const portal = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const started = useRef(false);

  const prepare = useCallback(async () => {
    setStep({ kind: 'loading' });
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      setStep({ kind: 'error', message: 'Não foi possível consultar a verificação em duas etapas.' });
      return;
    }
    const verified = data.totp[0];
    if (verified) {
      setStep({ kind: 'challenge', factorId: verified.id });
      return;
    }
    // Cadastros iniciados e não concluídos são descartados antes de gerar um novo QR Code
    for (const f of data.all.filter((x) => x.status !== 'verified')) {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `SGP ${new Date().toISOString().slice(0, 10)}`,
    });
    if (enrollError || !enrolled) {
      setStep({ kind: 'error', message: 'Não foi possível iniciar o cadastro do aplicativo autenticador. Verifique se a verificação em duas etapas (TOTP) está ativa no Supabase Auth.' });
      return;
    }
    setStep({ kind: 'enroll', factorId: enrolled.id, qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
  }, []);

  useEffect(() => {
    // Uma vez por visita: evita dois cadastros simultâneos (e QR Codes diferentes)
    if (session && profile && !mfaVerified && !started.current) {
      started.current = true;
      void prepare();
    }
  }, [session, profile, mfaVerified, prepare]);

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner label="Verificando sessão…" /></div>;
  if (!session || !profile) return <Navigate to="/login" replace />;
  if (mfaVerified) return <Navigate to={from} replace />;

  const done = async () => {
    // A consulta do Supabase só é enviada quando aguardada: registra o acesso antes de sair da tela
    await supabase.rpc('log_event', {
      p_action: 'login',
      p_summary: portal.kind === 'superadmin' ? 'Acesso ao painel do superadministrador' : 'Acesso ao painel administrativo',
    }).then(() => undefined, () => undefined);
    await refreshMfa();
    navigate(from, { replace: true });
  };

  const exit = (
    <button type="button" onClick={() => void signOut()} className="mt-5 inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700">
      <LogOut className="h-3.5 w-3.5" /> Sair e entrar com outra conta
    </button>
  );

  if (step.kind === 'enroll') {
    return (
      <AuthLayout title="Ative a verificação em duas etapas" description="Obrigatória para acessar o painel, que contém dados pessoais.">
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Instale um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator, Authy ou similar).</li>
          <li>No aplicativo, adicione uma conta lendo o QR Code abaixo.</li>
          <li>Digite o código de 6 dígitos que aparecer.</li>
        </ol>
        <div className="mb-3 flex justify-center rounded-lg border border-slate-200 bg-white p-3">
          <img src={step.qr} alt="QR Code para o aplicativo autenticador" className="h-44 w-44" />
        </div>
        <details className="mb-4 text-xs text-slate-500">
          <summary className="cursor-pointer">Não consegue ler o QR Code? Digite a chave</summary>
          <p className="mt-2 break-all rounded bg-slate-50 px-2 py-1.5 font-mono text-slate-700">{step.secret}</p>
        </details>
        <MfaCodeForm factorId={step.factorId} onVerified={done} submitLabel="Ativar e entrar" />
        {exit}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Verificação em duas etapas" description="Abra o aplicativo autenticador no celular e digite o código atual.">
      {step.kind === 'loading' && <Spinner />}
      {step.kind === 'error' && (
        <div className="flex flex-col gap-3">
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{step.message}</p>
          <Button variant="secondary" onClick={() => void prepare()}>Tentar novamente</Button>
        </div>
      )}
      {step.kind === 'challenge' && (
        <>
          <MfaCodeForm factorId={step.factorId} onVerified={done} submitLabel="Entrar" />
          <p className="mt-4 flex items-start gap-1.5 text-xs text-slate-500">
            <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Perdeu o acesso ao aplicativo? Peça ao administrador da rede para redefinir a sua verificação em duas etapas.
          </p>
        </>
      )}
      {exit}
    </AuthLayout>
  );
}
