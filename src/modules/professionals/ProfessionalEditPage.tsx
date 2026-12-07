import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Spinner } from '@/components/ui/Spinner';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/States';
import { ProfessionalForm } from '@/components/forms/ProfessionalForm';
import { getProfessional, saveProfessional } from '@/services/professionals';
import { professionalToForm, toProfessionalPayload, type FormValues } from '@/schemas/professional';

export default function ProfessionalEditPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['professional', id], queryFn: () => getProfessional(id) });
  const initial = useMemo(() => (query.data ? professionalToForm(query.data) : undefined), [query.data]);

  const onSubmit = async (values: FormValues) => {
    await saveProfessional(id, toProfessionalPayload(values), null);
    toast.success('Alterações salvas.');
    await queryClient.invalidateQueries({ queryKey: ['professional', id] });
    void queryClient.invalidateQueries({ queryKey: ['professionals'] });
    void queryClient.invalidateQueries({ queryKey: ['history', id] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
    navigate(`/admin/profissionais/${id}`);
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Editar profissional"
        breadcrumb={<><Link to="/admin/profissionais" className="hover:text-brand-700">Profissionais</Link> / {query.data?.profissional_nome ?? '…'}</>}
        description="Os vínculos são editados na aba “Vínculos e lotações” do profissional."
      />
      {query.isLoading ? <Spinner /> : query.isError ? (
        <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>
      ) : initial ? (
        <ProfessionalForm mode="edit" initialValues={initial} onSubmit={onSubmit} onCancel={() => navigate(`/admin/profissionais/${id}`)} submitLabel="Salvar alterações" />
      ) : null}
    </div>
  );
}
