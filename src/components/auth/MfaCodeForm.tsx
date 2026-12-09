import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/integrations/supabase/client';

export function mfaErrorMessage(err: unknown) {
  const m = (err as Error)?.message ?? '';
  if (/invalid|expired|code/i.test(m)) return 'Código inválido ou expirado. Confira o horário do celular e use o código atual do aplicativo.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (/fetch|network/i.test(m)) return 'Não foi possível conectar ao servidor.';
  return 'Não foi possível confirmar o código.';
}

/** Confirma o código de 6 dígitos do aplicativo autenticador para o fator informado */
export function MfaCodeForm({ factorId, onVerified, submitLabel = 'Confirmar' }: { factorId: string; onVerified: () => Promise<void> | void; submitLabel?: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('Informe os 6 dígitos exibidos no aplicativo.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (err) {
      setBusy(false);
      setCode('');
      setError(mfaErrorMessage(err));
      return;
    }
    try {
      await onVerified();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <Field label="Código do aplicativo autenticador" htmlFor="mfa-code">
        <Input
          id="mfa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          placeholder="000000"
          className="text-center font-mono text-lg tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          invalid={!!error}
        />
      </Field>
      <Button type="submit" size="lg" loading={busy} icon={<ShieldCheck className="h-4 w-4" />}>{submitLabel}</Button>
    </form>
  );
}
