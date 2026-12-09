import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/integrations/supabase/client';
import { usePortal } from '@/hooks/usePortal';
import { portalUrl } from '@/lib/portal';

const schema = z.object({ email: z.string().trim().min(1, 'Informe o e-mail.').email('E-mail inválido.') });

export default function ForgotPasswordPage() {
  const portal = usePortal();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<{ email: string }>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ email }) => {
    setError(null);
    const redirectTo = portalUrl(portal.kind === 'superadmin' ? 'superadmin' : 'consultor', '/redefinir-senha');
    const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (err && !/rate limit/i.test(err.message)) {
      setError(/fetch|network/i.test(err.message) ? 'Não foi possível conectar ao servidor.' : 'Não foi possível enviar o link agora. Tente novamente em alguns minutos.');
      return;
    }
    // Resposta neutra: não revela se o e-mail está cadastrado
    setSent(true);
  });

  return (
    <AuthLayout title="Recuperar senha" description="Enviaremos um link para redefinição da senha.">
      {sent ? (
        <div className="text-center">
          <MailCheck className="mx-auto h-10 w-10 text-emerald-600" />
          <p className="mt-3 text-sm text-slate-600">Se o e-mail estiver cadastrado, você receberá as instruções em instantes. Verifique também a caixa de spam.</p>
          <Link to="/login" className="mt-5 inline-block text-sm font-medium text-brand-700 hover:underline">Voltar para o login</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <Field label="E-mail" htmlFor="email" error={formState.errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" invalid={!!formState.errors.email} {...register('email')} />
          </Field>
          <Button type="submit" size="lg" loading={formState.isSubmitting}>Enviar link</Button>
          <Link to="/login" className="text-center text-xs font-medium text-slate-500 hover:text-brand-700">Voltar para o login</Link>
        </form>
      )}
    </AuthLayout>
  );
}
