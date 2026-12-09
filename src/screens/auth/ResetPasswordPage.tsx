import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { MfaCodeForm } from '@/components/auth/MfaCodeForm';

function passwordError(m: string) {
  if (/same/i.test(m)) return 'A nova senha deve ser diferente da anterior.';
  if (/weak|pwned|leaked|compromised|characters|password/i.test(m)) return 'A senha não atende à política de segurança. Use uma senha mais forte, que não tenha aparecido em vazamentos.';
  if (/aal2|mfa|assurance/i.test(m)) return 'Confirme a verificação em duas etapas antes de trocar a senha.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (/session|jwt|expired/i.test(m)) return 'O link de redefinição expirou. Solicite um novo.';
  return 'Não foi possível salvar a nova senha.';
}

const schema = z
  .object({
    password: z
      .string()
      .min(10, 'A senha deve ter ao menos 10 caracteres.')
      .regex(/[A-Za-z]/, 'Inclua ao menos uma letra.')
      .regex(/\d/, 'Inclua ao menos um número.'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem.' });

export default function ResetPasswordPage() {
  const { session, loading, refreshMfa } = useAuth();
  // Quem já tem verificação em duas etapas confirma o código antes de trocar a senha
  const [mfaFactor, setMfaFactor] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    if (!session) { setChecking(false); return; }
    let active = true;
    (async () => {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2') {
        const { data: f } = await supabase.auth.mfa.listFactors();
        if (active) setMfaFactor(f?.totp[0]?.id ?? null);
      }
      if (active) setChecking(false);
    })();
    return () => { active = false; };
  }, [session]);
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<{ password: string; confirm: string }>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ password }) => {
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      setError(passwordError(err.message));
      return;
    }
    toast.success('Senha definida com sucesso.');
    navigate('/', { replace: true });
  });

  if (loading || checking) return <Spinner />;

  if (session && mfaFactor) {
    return (
      <AuthLayout title="Verificação em duas etapas" description="Digite o código do aplicativo autenticador para definir a nova senha.">
        <MfaCodeForm factorId={mfaFactor} onVerified={async () => { await refreshMfa(); setMfaFactor(null); }} submitLabel="Continuar" />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Definir nova senha" description="Use ao menos 10 caracteres, com letras e números.">
      {!session ? (
        <p className="text-sm text-slate-600">O link de redefinição é inválido ou expirou. Solicite um novo link na página de recuperação de senha.</p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <Field label="Nova senha" htmlFor="password" error={formState.errors.password?.message}>
            <div className="relative">
              <Input id="password" type={show ? 'text' : 'password'} autoComplete="new-password" className="pr-10" invalid={!!formState.errors.password} {...register('password')} />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field label="Confirmar senha" htmlFor="confirm" error={formState.errors.confirm?.message}>
            <Input id="confirm" type={show ? 'text' : 'password'} autoComplete="new-password" invalid={!!formState.errors.confirm} {...register('confirm')} />
          </Field>
          <Button type="submit" size="lg" loading={formState.isSubmitting}>Salvar senha</Button>
        </form>
      )}
    </AuthLayout>
  );
}
