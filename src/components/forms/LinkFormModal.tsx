import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FieldInput } from './FieldInput';
import { LINK_FIELDS } from '@/schemas/fields';
import { buildLinkSchema, linkToForm, toLinkPayload } from '@/schemas/professional';
import { saveLink } from '@/services/professionals';
import type { ProfessionalLink } from '@/types';
import { parseError } from '@/utils/errors';
import { cn } from '@/utils/cn';

const schema = buildLinkSchema();

interface LinkFormModalProps {
  open: boolean;
  professionalId: string;
  professionalName?: string;
  link: ProfessionalLink | null;
  onClose: () => void;
  onSaved: () => void;
}

export function LinkFormModal({ open, professionalId, professionalName, link, onClose, onSaved }: LinkFormModalProps) {
  const methods = useForm<Record<string, string>>({ resolver: zodResolver(schema) as never, defaultValues: linkToForm(link), mode: 'onTouched' });
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      methods.reset(linkToForm(link));
      setServerError(null);
    }
  }, [open, link, methods]);

  const submit = methods.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await saveLink(professionalId, toLinkPayload(values), link?.id ?? null);
      onSaved();
    } catch (e) {
      const p = parseError(e);
      for (const [k, m] of Object.entries(p.fields)) methods.setError(k.toLowerCase(), { type: 'server', message: m });
      setServerError(p.message);
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={link ? 'Editar vínculo' : 'Novo vínculo'}
      description={professionalName}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={methods.formState.isSubmitting}>Cancelar</Button>
          <Button onClick={() => void submit()} loading={methods.formState.isSubmitting}>Salvar vínculo</Button>
        </>
      }
    >
      <FormProvider {...methods}>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
          {serverError && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {serverError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {LINK_FIELDS.map((d) => (
              <FieldInput key={d.column} def={d} className={cn((d.column === 'co_entidade' || d.column === 'co_funcao') && 'sm:col-span-2')} />
            ))}
          </div>
        </form>
      </FormProvider>
    </Modal>
  );
}
