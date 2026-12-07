import { useState } from 'react';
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
import { errorMessage } from '@/utils/errors';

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
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<{ password: string; confirm: string }>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ password }) => {
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      setError(/same/i.test(err.message) ? 'A nova senha deve ser diferente da anterior.' : errorMessage(err));
      return;
    }
    toast.success('Senha definida com sucesso.');
    navigate('/admin', { replace: true });
  });

  if (loading) return <Spinner />;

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
