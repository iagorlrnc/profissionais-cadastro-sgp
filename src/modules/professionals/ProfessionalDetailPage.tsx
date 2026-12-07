import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Download, Eye, EyeOff, GraduationCap, History, IdCard, Link2, MapPin, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, situacaoTone } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LinkFormModal } from '@/components/forms/LinkFormModal';
import { AuditEntry } from '@/components/AuditEntry';
import { FIELDS, type FieldDef, type FieldGroup } from '@/schemas/fields';
import { deleteLink, deleteProfessional, getProfessional, getProfessionalHistory, getProfessionalLinks } from '@/services/professionals';
import { useLookups, useMunicipios, useUfs } from '@/hooks/useLookups';
import { useAuth } from '@/hooks/useAuth';
import type { LinkOverview, Professional } from '@/types';
import { displayCep, displayCpf, displayPhone, formatDate, formatDateTime } from '@/utils/format';
import { hideCpf } from '@/utils/masks';
import { errorMessage } from '@/utils/errors';
import { exportProfessionals } from '@/services/exports';

const TABS = [
  { id: 'identificacao', label: 'Identificação', icon: <IdCard className="h-4 w-4" /> },
  { id: 'endereco', label: 'Endereço', icon: <MapPin className="h-4 w-4" /> },
  { id: 'caracteristicas', label: 'Características pessoais', icon: <UserRound className="h-4 w-4" /> },
  { id: 'formacao', label: 'Formação acadêmica', icon: <GraduationCap className="h-4 w-4" /> },
  { id: 'vinculo', label: 'Vínculos e lotações', icon: <Link2 className="h-4 w-4" /> },
  { id: 'historico', label: 'Histórico de alterações', icon: <History className="h-4 w-4" /> },
];

const ORIGEM: Record<string, string> = { publico: 'Formulário público', admin: 'Painel administrativo', importacao: 'Importação de planilha' };

export default function ProfessionalDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('identificacao');
  const [showCpf, setShowCpf] = useState(false);
  const [linkModal, setLinkModal] = useState<{ open: boolean; link: LinkOverview | null }>({ open: false, link: null });
  const [linkToDelete, setLinkToDelete] = useState<LinkOverview | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const prof = useQuery({ queryKey: ['professional', id], queryFn: () => getProfessional(id) });
  const links = useQuery({ queryKey: ['links', 'professional', id], queryFn: () => getProfessionalLinks(id) });
  const history = useQuery({ queryKey: ['history', id], queryFn: () => getProfessionalHistory(id), enabled: tab === 'historico' });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['links'] });
    void queryClient.invalidateQueries({ queryKey: ['history', id] });
    void queryClient.invalidateQueries({ queryKey: ['professionals'] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
  };

  const removeLink = useMutation({
    mutationFn: (linkId: string) => deleteLink(linkId),
    onSuccess: () => { toast.success('Vínculo excluído.'); setLinkToDelete(null); invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removeProf = useMutation({
    mutationFn: () => deleteProfessional(id),
    onSuccess: () => { toast.success('Cadastro excluído.'); invalidate(); navigate('/admin/profissionais', { replace: true }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  // Planilha no modelo oficial com uma linha por vínculo (CPF completo filtra só este profissional)
  const exporting = useMutation({
    mutationFn: () => exportProfessionals({ search: prof.data!.profissional_cpf }, 'xlsx', 'cadastro_profissional'),
    onSuccess: (n) => toast.success(`Planilha gerada com ${n} ${n === 1 ? 'linha' : 'linhas'}.`),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (prof.isLoading) return <Spinner />;
  if (prof.isError || !prof.data) return <Card><ErrorState error={prof.error} onRetry={() => prof.refetch()} /></Card>;
  const p = prof.data;
  const ativo = links.data?.some((l) => l.ativo);

  return (
    <div>
      <PageHeader
        breadcrumb={<Link to="/admin/profissionais" className="hover:text-brand-700">Profissionais</Link>}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {p.profissional_nome}
            {links.data && <Badge tone={ativo ? 'success' : 'neutral'}>{ativo ? 'Ativo' : 'Sem vínculo ativo'}</Badge>}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs">
              CPF {showCpf ? displayCpf(p.profissional_cpf) : hideCpf(p.profissional_cpf)}
              <button type="button" onClick={() => setShowCpf((s) => !s)} className="text-slate-400 hover:text-slate-600" aria-label={showCpf ? 'Ocultar CPF' : 'Mostrar CPF'}>
                {showCpf ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </span>
            <span className="font-mono text-xs">Protocolo {p.protocolo}</span>
            <span>Cadastrado em {formatDateTime(p.created_at)} · {ORIGEM[p.origem] ?? p.origem}</span>
          </span>
        }
        actions={
          <>
            {isAdmin && <Button variant="secondary" className="text-red-600" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>Excluir</Button>}
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={exporting.isPending} onClick={() => exporting.mutate()}>Baixar planilha</Button>
            <Link to={`/admin/profissionais/${id}/editar`}><Button icon={<Pencil className="h-4 w-4" />}>Editar dados</Button></Link>
          </>
        }
      />

      <Card>
        <div className="px-4 sm:px-5">
          <Tabs items={TABS.map((t) => (t.id === 'vinculo' ? { ...t, count: links.data?.length } : t))} value={tab} onChange={setTab} />
        </div>
        <div className="p-5">
          {tab === 'vinculo' ? (
            <LinksTab
              links={links}
              isAdmin={isAdmin}
              onAdd={() => setLinkModal({ open: true, link: null })}
              onEdit={(l) => setLinkModal({ open: true, link: l })}
              onDelete={setLinkToDelete}
            />
          ) : tab === 'historico' ? (
            history.isLoading ? <Spinner /> : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : history.data?.length ? (
              <ul className="max-w-3xl">{history.data.map((h) => <AuditEntry key={h.id} log={h} />)}</ul>
            ) : <EmptyState title="Sem registros no histórico" />
          ) : (
            <FieldsGrid professional={p} group={tab as FieldGroup} />
          )}
        </div>
      </Card>

      <LinkFormModal
        open={linkModal.open}
        professionalId={id}
        professionalName={p.profissional_nome}
        link={linkModal.link}
        onClose={() => setLinkModal({ open: false, link: null })}
        onSaved={() => { toast.success('Vínculo salvo.'); setLinkModal({ open: false, link: null }); invalidate(); }}
      />
      <ConfirmDialog
        open={!!linkToDelete}
        title="Excluir vínculo"
        description={`Excluir o vínculo com a instituição ${linkToDelete?.instituicao_nome ?? linkToDelete?.co_entidade}? A exclusão ficará registrada no histórico.`}
        confirmLabel="Excluir vínculo"
        loading={removeLink.isPending}
        onConfirm={() => linkToDelete && removeLink.mutate(linkToDelete.id)}
        onClose={() => setLinkToDelete(null)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Excluir cadastro"
        description={<>Excluir definitivamente o cadastro de <strong>{p.profissional_nome}</strong> e todos os seus vínculos? Esta ação não pode ser desfeita.</>}
        confirmLabel="Excluir definitivamente"
        loading={removeProf.isPending}
        onConfirm={() => removeProf.mutate()}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function FieldsGrid({ professional, group }: { professional: Professional; group: FieldGroup }) {
  const { label } = useLookups();
  const ufs = useUfs();
  const municipios = useMunicipios(professional.profissional_co_uf_res);
  const rec = professional as unknown as Record<string, unknown>;

  const display = (d: FieldDef): string => {
    const v = rec[d.column];
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '—';
    switch (d.kind) {
      case 'code': return `${label(d.domain!, v as number)} (${v})`;
      case 'multicode': return (v as number[]).map((c) => label(d.domain!, c)).join('; ');
      case 'date': return formatDate(String(v));
      case 'cpf': return hideCpf(String(v));
      case 'phone': return displayPhone(String(v));
      case 'cep': return displayCep(String(v));
      case 'uf': {
        const u = ufs.data?.find((x) => x.code === v);
        return u ? `${u.nome} (${u.sigla}) — ${v}` : String(v);
      }
      case 'municipio': {
        const m = municipios.data?.find((x) => x.code === v);
        return m ? `${m.nome} — ${v}` : String(v);
      }
      default: return String(v);
    }
  };

  return (
    <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
      {FIELDS.filter((d) => d.group === group).map((d) => (
        <div key={d.column} className={d.kind === 'multicode' ? 'sm:col-span-2 lg:col-span-3' : undefined}>
          <dt className="text-xs font-medium text-slate-500">{d.label}</dt>
          <dd className="mt-0.5 text-sm text-slate-900">{display(d)}</dd>
          <dd className="mt-0.5 font-mono text-[10px] text-slate-400">{d.key}</dd>
        </div>
      ))}
    </dl>
  );
}

function LinksTab({ links, isAdmin, onAdd, onEdit, onDelete }: {
  links: UseQueryResult<LinkOverview[]>;
  isAdmin: boolean;
  onAdd: () => void;
  onEdit: (l: LinkOverview) => void;
  onDelete: (l: LinkOverview) => void;
}) {
  if (links.isLoading) return <Spinner />;
  if (links.isError) return <ErrorState error={links.error} onRetry={() => links.refetch()} />;
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">Um profissional pode possuir mais de um vínculo com a rede.</p>
        <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={onAdd}>Adicionar vínculo</Button>
      </div>
      {!links.data?.length ? (
        <EmptyState title="Nenhum vínculo registrado" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {links.data.map((l) => (
            <div key={l.id} className="rounded-lg border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{l.instituicao_nome ?? 'Instituição sem nome cadastrado'}</p>
                  <p className="text-xs text-slate-500">INEP {l.co_entidade}{l.co_entidade === '99999999' ? ' (rede)' : ''}</p>
                </div>
                <Badge tone={situacaoTone(l.situacao_vinculo_profissional_rede)}>{l.situacao_vinculo ?? l.situacao_vinculo_profissional_rede}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div className="col-span-2"><dt className="text-xs text-slate-500">Função</dt><dd>{l.funcao ?? l.co_funcao}</dd></div>
                <div><dt className="text-xs text-slate-500">Tipo de vínculo</dt><dd>{l.tipo_vinculo ?? l.co_tipo_vinculo}</dd></div>
                <div><dt className="text-xs text-slate-500">Carga horária</dt><dd>{l.carga_horaria_semanal ? `${l.carga_horaria_semanal} h/semana` : '—'}</dd></div>
                <div><dt className="text-xs text-slate-500">Vínculo</dt><dd>{formatDate(l.data_inicio_vinculo_profissional_rede)} – {l.data_fim_vinculo_profissional_rede ? formatDate(l.data_fim_vinculo_profissional_rede) : 'atual'}</dd></div>
                <div><dt className="text-xs text-slate-500">Função</dt><dd>{formatDate(l.data_ingresso)} – {l.data_fim ? formatDate(l.data_fim) : 'atual'}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-slate-500">Matrícula</dt><dd>{l.profissional_identificacao_instituicao ?? '—'}</dd></div>
              </dl>
              <div className="mt-3 flex justify-end gap-1 border-t border-slate-100 pt-3">
                <Button variant="ghost" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(l)}>Editar</Button>
                {isAdmin && <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onDelete(l)}>Excluir</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
