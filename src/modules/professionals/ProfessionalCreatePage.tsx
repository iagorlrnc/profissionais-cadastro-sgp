import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProfessionalForm } from '@/components/forms/ProfessionalForm';
import { saveProfessional } from '@/services/professionals';
import { emptyFormValues, toLinkPayloads, toProfessionalPayload, type FormValues } from '@/schemas/professional';
import { useSettings } from '@/hooks/useSettings';
import { useMemo } from 'react';

export default function ProfessionalCreatePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { settings } = useSettings();
  const initial = useMemo(
    () => (settings.default_uf ? { ...emptyFormValues(true), profissional_co_uf_res: String(settings.default_uf) } : undefined),
    [settings.default_uf],
  );

  const onSubmit = async (values: FormValues) => {
    const id = await saveProfessional(null, toProfessionalPayload(values), toLinkPayloads(values));
    toast.success('Profissional cadastrado com sucesso.');
    void queryClient.invalidateQueries({ queryKey: ['professionals'] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
    navigate(`/admin/profissionais/${id}`, { replace: true });
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Cadastrar profissional" description="Preencha as etapas conforme a planilha oficial. Vínculos adicionais podem ser incluídos após o cadastro." />
      <ProfessionalForm mode="create" initialValues={initial} onSubmit={onSubmit} onCancel={() => navigate(-1)} submitLabel="Salvar cadastro" />
    </div>
  );
}
