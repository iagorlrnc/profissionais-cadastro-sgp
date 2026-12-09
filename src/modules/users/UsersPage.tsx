import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, Plus, ShieldOff, Trash2, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field } from '@/components/ui/Field';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/tables/DataTable';
import { createAdminUser, deleteAdminUser, fetchAdminUsers, resetAdminUserMfa, sendPasswordReset, updateAdminUser } from '@/services/users';
import { useAuth } from '@/hooks/useAuth';
import { fetchNetworks } from '@/services/networks';
import type { AdminUser, Network, Role } from '@/types';
import { errorMessage } from '@/utils/errors';
import { formatDate } from '@/utils/format';

const schema = z.object({
  full_name: z.string().trim().min(2, 'Informe o nome completo.').max(150),
  email: z.string().trim().email('E-mail inválido.'),
  role: z.enum(['superadmin', 'admin', 'operador']),
  network_id: z.string().optional(),
  mode: z.enum(['invite', 'password']),
  password: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.mode === 'password' && (!v.password || v.password.length < 10 || !/[A-Za-z]/.test(v.password) || !/\d/.test(v.password))) {
    ctx.addIssue({ code: 'custom', path: ['password'], message: 'Mínimo de 10 caracteres, com letras e números.' });
  }
});
// O superadmin informa a rede de administradores e operadores; nas redes, a rede é a do próprio usuário
const withNetwork = (requireNetwork: boolean) => schema.superRefine((v, ctx) => {
  if (requireNetwork && v.role !== 'superadmin' && !v.network_id) {
    ctx.addIssue({ code: 'custom', path: ['network_id'], message: 'Selecione a rede de ensino.' });
  }
});
type Values = z.infer<typeof schema>;

const ROLE_LABEL: Record<Role, string> = { superadmin: 'Superadministrador', admin: 'Administrador', operador: 'Operador' };

export default function UsersPage() {
  const queryClient = useQueryClient();
  const { profile, isSuperadmin } = useAuth();
  const [creating, setCreating] = useState(false);
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks, enabled: isSuperadmin });
  const networkSigla = (id: string | null) => (id ? networks.data?.find((n) => n.id === id)?.sigla.toUpperCase() ?? '—' : 'Todas');
  const [toDelete, setToDelete] = useState<AdminUser | null>(null);
  const [toResetMfa, setToResetMfa] = useState<AdminUser | null>(null);
  const users = useQuery({ queryKey: ['admin-users'], queryFn: fetchAdminUsers });
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['admin-users'] });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { role?: Role; active?: boolean } }) => updateAdminUser(id, patch),
    onSuccess: () => { toast.success('Permissões atualizadas.'); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteAdminUser(id),
    onSuccess: () => { toast.success('Usuário removido.'); setToDelete(null); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const resetMfa = useMutation({
    mutationFn: (id: string) => resetAdminUserMfa(id),
    onSuccess: () => { toast.success('Verificação em duas etapas redefinida. No próximo acesso o usuário cadastra o aplicativo de novo.'); setToResetMfa(null); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reset = useMutation({
    mutationFn: (u: AdminUser) => sendPasswordReset(u.email, u.role),
    onSuccess: () => toast.success('Link de redefinição de senha enviado.'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<AdminUser>[] = [
    {
      key: 'nome', header: 'Usuário',
      render: (u) => (
        <div>
          <p className="font-medium text-slate-900">{u.full_name}{u.user_id === profile?.user_id && <span className="ml-2 text-xs font-normal text-slate-400">(você)</span>}</p>
          <p className="text-xs text-slate-500">{u.email}</p>
        </div>
      ),
    },
    {
      key: 'perfil', header: 'Perfil',
      render: (u) => u.user_id === profile?.user_id || u.role === 'superadmin' ? <Badge tone="brand">{ROLE_LABEL[u.role]}</Badge> : (
        <Select className="h-8 w-40 py-0 text-xs" value={u.role} disabled={update.isPending} onChange={(e) => update.mutate({ id: u.user_id, patch: { role: e.target.value as Role } })}>
          <option value="admin">Administrador</option>
          <option value="operador">Operador</option>
        </Select>
      ),
    },
    {
      key: 'status', header: 'Status',
      render: (u) => (
        <label className="inline-flex items-center gap-2 text-xs">
          <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={u.active} disabled={u.user_id === profile?.user_id || update.isPending} onChange={(e) => update.mutate({ id: u.user_id, patch: { active: e.target.checked } })} />
          <Badge tone={u.active ? 'success' : 'neutral'}>{u.active ? 'Ativo' : 'Bloqueado'}</Badge>
        </label>
      ),
    },
    ...(isSuperadmin ? [{ key: 'rede', header: 'Rede', render: (u: AdminUser) => <Badge tone={u.network_id ? 'neutral' : 'brand'}>{networkSigla(u.network_id)}</Badge> }] : []),
    { key: 'criado', header: 'Desde', render: (u) => formatDate(u.created_at) },
    {
      key: 'acoes', header: '', className: 'text-right',
      render: (u) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" icon={<KeyRound className="h-3.5 w-3.5" />} loading={reset.isPending && reset.variables?.email === u.email} onClick={() => reset.mutate(u)}>Redefinir senha</Button>
          {u.user_id !== profile?.user_id && <Button variant="ghost" size="sm" icon={<ShieldOff className="h-3.5 w-3.5" />} title="Para quem perdeu o celular com o aplicativo autenticador" onClick={() => setToResetMfa(u)}>Redefinir 2 etapas</Button>}
          {u.user_id !== profile?.user_id && <Button variant="ghost" size="icon" aria-label="Remover" title="Remover" className="text-red-600 hover:bg-red-50" onClick={() => setToDelete(u)}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Usuários e permissões"
        description={isSuperadmin
          ? 'Usuários de todas as redes. Administradores e operadores enxergam somente os dados da própria rede.'
          : 'Administradores têm acesso completo à rede; operadores consultam, cadastram e editam profissionais e acessam relatórios.'}
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Novo usuário</Button>}
      />
      <Card>
        <DataTable columns={columns} rows={users.data} rowKey={(u) => u.user_id} loading={users.isLoading} error={users.error} onRetry={() => users.refetch()} />
      </Card>
      <CreateUserModal open={creating} superadmin={isSuperadmin} networks={networks.data ?? []} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); invalidate(); }} />
      <ConfirmDialog
        open={!!toDelete}
        title="Remover usuário"
        description={`Remover o acesso de ${toDelete?.full_name} (${toDelete?.email})? A conta será excluída do sistema de autenticação.`}
        confirmLabel="Remover usuário"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.user_id)}
        onClose={() => setToDelete(null)}
      />
      <ConfirmDialog
        open={!!toResetMfa}
        title="Redefinir verificação em duas etapas"
        description={`Remover o aplicativo autenticador cadastrado por ${toResetMfa?.full_name} (${toResetMfa?.email})? Faça isso só depois de confirmar a identidade da pessoa: no próximo acesso ela cadastrará um novo aplicativo.`}
        confirmLabel="Redefinir"
        loading={resetMfa.isPending}
        onConfirm={() => toResetMfa && resetMfa.mutate(toResetMfa.user_id)}
        onClose={() => setToResetMfa(null)}
      />
    </div>
  );
}

function CreateUserModal({ open, superadmin, networks, onClose, onCreated }: {
  open: boolean; superadmin: boolean; networks: Network[]; onClose: () => void; onCreated: () => void;
}) {
  const { register, handleSubmit, watch, reset, formState } = useForm<Values>({
    resolver: zodResolver(withNetwork(superadmin)),
    defaultValues: { full_name: '', email: '', role: superadmin ? 'admin' : 'operador', network_id: '', mode: 'invite', password: '' },
  });
  const [error, setError] = useState<string | null>(null);
  const mode = watch('mode');
  const role = watch('role');

  const close = () => { reset(); setError(null); onClose(); };
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await createAdminUser({
        email: v.email, full_name: v.full_name, role: v.role,
        network_id: superadmin ? (v.role === 'superadmin' ? null : v.network_id || null) : undefined,
        password: v.mode === 'password' ? v.password : undefined,
      });
      toast.success(r.invited ? 'Convite enviado por e-mail.' : 'Usuário criado.');
      reset();
      onCreated();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <Modal
      open={open}
      onClose={close}
      title="Novo usuário administrativo"
      description="O usuário acessará o painel com o perfil selecionado."
      footer={<><Button variant="secondary" onClick={close}>Cancelar</Button><Button icon={<UserCog className="h-4 w-4" />} loading={formState.isSubmitting} onClick={() => void submit()}>Criar usuário</Button></>}
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
        <Field label="Nome completo" htmlFor="u-name" required error={formState.errors.full_name?.message}><Input id="u-name" {...register('full_name')} /></Field>
        <Field label="E-mail" htmlFor="u-email" required error={formState.errors.email?.message}><Input id="u-email" type="email" {...register('email')} /></Field>
        <Field label="Perfil" htmlFor="u-role" required>
          <Select id="u-role" {...register('role')}>
            <option value="operador">Operador</option>
            <option value="admin">Administrador</option>
            {superadmin && <option value="superadmin">Superadministrador (todas as redes)</option>}
          </Select>
        </Field>
        {superadmin && role !== 'superadmin' && (
          <Field label="Rede de ensino" htmlFor="u-net" required error={formState.errors.network_id?.message} hint="O usuário acessará consultor.* e verá somente os dados desta rede.">
            <Select id="u-net" {...register('network_id')}>
              <option value="">Selecione…</option>
              {networks.map((n) => <option key={n.id} value={n.id}>{n.sigla.toUpperCase()} · {n.nome}{n.active ? '' : ' (inativa)'}</option>)}
            </Select>
          </Field>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-slate-700">Acesso inicial</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" value="invite" className="accent-brand-700" {...register('mode')} /> Enviar convite por e-mail (o usuário define a senha)</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" value="password" className="accent-brand-700" {...register('mode')} /> Definir senha provisória</label>
        </fieldset>
        {mode === 'password' && (
          <Field label="Senha provisória" htmlFor="u-pass" required error={formState.errors.password?.message} hint="Oriente o usuário a alterá-la no primeiro acesso.">
            <Input id="u-pass" type="password" autoComplete="new-password" {...register('password')} />
          </Field>
        )}
      </form>
    </Modal>
  );
}
