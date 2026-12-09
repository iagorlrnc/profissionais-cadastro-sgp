import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { AuditEntry, ACTION_META } from '@/components/AuditEntry';
import { fetchAuditLogs } from '@/services/audit';
import { useDebounce } from '@/hooks/useDebounce';
import type { AuditAction } from '@/types';
import { useAuth } from '@/hooks/useAuth';

export default function AuditPage() {
  const { isSuperadmin } = useAuth();
  const [action, setAction] = useState<AuditAction | ''>('');
  const [user, setUser] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const debouncedUser = useDebounce(user);
  const q = useQuery({
    queryKey: ['audit', action, debouncedUser, from, to, page],
    queryFn: () => fetchAuditLogs({ action, user: debouncedUser, from, to, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
  const upd = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  return (
    <div>
      <PageHeader
        title="Histórico de alterações"
        description={<span className="inline-flex items-center gap-1.5"><Lock className="h-3.5 w-3.5" /> Registro imutável das operações. Os dados pessoais dos cadastros não são gravados nem exibidos no histórico.</span>}
      />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Operação</span>
          <Select value={action} onChange={(e) => upd(setAction)(e.target.value as AuditAction | '')}>
            <option value="">Todas</option>
            {Object.entries(ACTION_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Usuário (e-mail)</span>
          <Input value={user} onChange={(e) => upd(setUser)(e.target.value)} placeholder="nome@orgao.gov.br" />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">De</span>
          <Input type="date" value={from} onChange={(e) => upd(setFrom)(e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-slate-500">Até</span>
          <Input type="date" value={to} min={from || undefined} onChange={(e) => upd(setTo)(e.target.value)} />
        </label>
      </Card>
      <Card>
        {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.rows.length ? (
          <EmptyState title="Nenhum registro encontrado" />
        ) : (
          <>
            <ul className="p-5">{q.data.rows.map((log) => <AuditEntry key={log.id} log={log} restricted={isSuperadmin} />)}</ul>
            <Pagination page={page} pageSize={25} total={q.data.total} onPageChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
