import { useEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { Stepper } from './Stepper';
import { FieldInput } from './FieldInput';
import { FIELDS, GROUP_LABELS, type FieldGroup } from '@/schemas/fields';
import { STEPS, buildProfessionalSchema, emptyFormValues, stepFields, type FormValues } from '@/schemas/professional';
import { useLookups } from '@/hooks/useLookups';
import { parseError } from '@/utils/errors';
import { formatDateTime } from '@/utils/format';
import { cn } from '@/utils/cn';

const WIDE = new Set([
  'profissional_nome',
  'profissional_ds_logradouro_res',
  'no_instituicao_ensino_formacao_academica',
  'natureza_instituicao_medio_profissional',
  'co_area_conhecimento_formacao_academica',
  'co_entidade',
  'co_funcao',
  'profissional_localizacao_diferenciada',
]);
const FULL = new Set(['profissional_deficiencia']);

const STEP_DESCRIPTIONS: Record<FieldGroup, string> = {
  identificacao: 'Informe os dados de identificação conforme os documentos oficiais.',
  endereco: 'Endereço de residência. A UF e o município são armazenados com os códigos do IBGE.',
  caracteristicas: 'Informação protegida, utilizada apenas para fins de inclusão e acessibilidade.',
  formacao: 'Formação acadêmica relacionada à atuação profissional.',
  vinculo: 'Vínculo com a rede de ensino e lotação na instituição.',
};

// Rascunho com dados pessoais fica no navegador por no máximo 24 horas
const DRAFT_TTL = 24 * 60 * 60 * 1000;

interface Draft {
  values: FormValues;
  step: number;
  savedAt: string;
}

export interface ProfessionalFormProps {
  mode: 'public' | 'create' | 'edit';
  initialValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  onCancel?: () => void;
  draftKey?: string;
  submitLabel?: string;
  /** Rodapé adicional exibido na última etapa (ex.: aviso LGPD) */
  consent?: string;
}

function readDraft(key?: string): Draft | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (Date.now() - new Date(d.savedAt).getTime() > DRAFT_TTL) {
      localStorage.removeItem(key);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export function ProfessionalForm({ mode, initialValues, onSubmit, onCancel, draftKey, submitLabel = 'Finalizar cadastro', consent }: ProfessionalFormProps) {
  const includeLink = mode !== 'edit';
  const steps = useMemo(() => STEPS.filter((s) => includeLink || s.id !== 'vinculo'), [includeLink]);
  const schema = useMemo(() => buildProfessionalSchema(includeLink), [includeLink]);
  const lookups = useLookups();
  const methods = useForm<FormValues>({
    resolver: zodResolver(schema) as never,
    defaultValues: initialValues ?? emptyFormValues(includeLink),
    mode: 'onTouched',
  });
  const { handleSubmit, trigger, setError, reset, getValues, formState } = methods;
  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(draftKey));
  const [accepted, setAccepted] = useState(!consent);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialValues) reset(initialValues);
  }, [initialValues, reset]);

  const goTo = (i: number) => {
    setStep(i);
    setMaxReached((m) => Math.max(m, i));
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const next = async () => {
    const valid = await trigger(stepFields(steps[step].id) as never, { shouldFocus: true });
    if (valid) goTo(step + 1);
  };

  const focusFirstError = (errors: FieldErrors) => {
    const keys = Object.keys(errors);
    const idx = steps.findIndex((s) => stepFields(s.id).some((c) => keys.includes(c)));
    if (idx >= 0 && idx !== step) goTo(idx);
  };

  const submit = handleSubmit(
    async (values) => {
      setServerError(null);
      try {
        await onSubmit(values);
        if (draftKey) localStorage.removeItem(draftKey);
      } catch (err) {
        const parsed = parseError(err);
        const fieldErrors: Record<string, { type: string; message: string }> = {};
        for (const [key, message] of Object.entries(parsed.fields)) {
          const col = key.toLowerCase();
          if (FIELDS.some((d) => d.column === col)) {
            setError(col as never, { type: 'server', message });
            fieldErrors[col] = { type: 'server', message };
          }
        }
        focusFirstError(fieldErrors as FieldErrors);
        setServerError(parsed.message);
        topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    (errors) => {
      focusFirstError(errors);
      toast.error('Revise os campos destacados antes de finalizar.');
    },
  );

  const saveDraft = () => {
    if (!draftKey) return;
    const d: Draft = { values: getValues(), step, savedAt: new Date().toISOString() };
    localStorage.setItem(draftKey, JSON.stringify(d));
    setDraft(d);
    toast.success('Rascunho salvo neste navegador por até 24 horas. Em computador compartilhado, descarte o rascunho ao terminar.');
  };

  const restoreDraft = () => {
    if (!draft) return;
    reset({ ...emptyFormValues(includeLink), ...draft.values });
    setMaxReached(draft.step);
    goTo(draft.step);
    setDraft(null);
    toast.success('Rascunho restaurado.');
  };

  const discardDraft = () => {
    if (draftKey) localStorage.removeItem(draftKey);
    setDraft(null);
  };

  if (lookups.isLoading) return <Spinner label="Carregando formulário…" />;
  if (lookups.isError) return <ErrorState error={lookups.error} onRetry={() => lookups.refetch()} />;

  const current = steps[step];
  const isLast = step === steps.length - 1;
  const fields = FIELDS.filter((d) => d.group === current.id);

  return (
    <FormProvider {...methods}>
      <div ref={topRef} className="scroll-mt-24" />
      {draft && (
        <div className="mb-4 flex flex-col gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 sm:flex-row sm:items-center sm:justify-between">
          <p>Há um rascunho salvo neste navegador em {formatDateTime(draft.savedAt)}.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={restoreDraft}>Continuar rascunho</Button>
            <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={discardDraft}>Descartar</Button>
          </div>
        </div>
      )}

      <Card className="mb-4 px-4 py-5 sm:px-6">
        <Stepper steps={steps} current={step} maxReached={mode === 'edit' ? steps.length - 1 : maxReached} onSelect={goTo} />
      </Card>

      <form onSubmit={(e) => { e.preventDefault(); if (isLast || mode === 'edit') void submit(); else void next(); }} noValidate>
        <Card className="animate-fade-in" key={current.id}>
          <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
            <p className="text-xs font-medium tracking-wide text-brand-700 uppercase">Etapa {step + 1} de {steps.length}</p>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">{GROUP_LABELS[current.id as FieldGroup]}</h2>
            <p className="mt-1 text-sm text-slate-500">{STEP_DESCRIPTIONS[current.id as FieldGroup]}</p>
          </div>

          {serverError && (
            <div className="mx-5 mt-5 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 sm:mx-6" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="grid gap-x-5 gap-y-5 px-5 py-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
            {fields.map((d) => (
              <FieldInput
                key={d.column}
                def={d}
                multiInep={includeLink && d.column === 'co_entidade'}
                className={cn(FULL.has(d.column) && 'sm:col-span-2 lg:col-span-3', WIDE.has(d.column) && 'sm:col-span-2')}
              />
            ))}
          </div>

          {isLast && consent && (
            <label className="mx-5 mb-5 flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 sm:mx-6">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>{consent}</span>
            </label>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              {step > 0 ? (
                <Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => goTo(step - 1)}>Voltar</Button>
              ) : (
                onCancel && <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
              )}
              {draftKey && (
                <Button variant="ghost" icon={<Save className="h-4 w-4" />} onClick={saveDraft}>Salvar e continuar depois</Button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              {!isLast && (
                <Button type={mode === 'edit' ? 'button' : 'submit'} variant={mode === 'edit' ? 'secondary' : 'primary'} size="lg" icon={<ArrowRight className="h-4 w-4" />} className="flex-row-reverse" onClick={mode === 'edit' ? () => void next() : undefined}>
                  Próximo
                </Button>
              )}
              {(isLast || mode === 'edit') && (
                <Button type={isLast ? 'submit' : 'button'} size="lg" loading={formState.isSubmitting} disabled={!accepted} icon={<CheckCircle2 className="h-4 w-4" />} onClick={isLast ? undefined : () => void submit()}>
                  {submitLabel}
                </Button>
              )}
            </div>
          </div>
        </Card>
      </form>
      <p className="mt-3 text-center text-xs text-slate-500">Campos marcados com <span className="text-red-600">*</span> são obrigatórios.</p>
    </FormProvider>
  );
}
