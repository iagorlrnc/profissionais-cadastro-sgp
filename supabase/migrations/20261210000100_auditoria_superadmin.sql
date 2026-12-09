-- Histórico de alterações (auditoria) exclusivo do superadministrador.
-- Administradores e operadores das redes continuam gerando registros (triggers e RPCs
-- SECURITY DEFINER gravam normalmente), mas não podem mais consultá-los.

drop policy if exists audit_logs_network_read on public.audit_logs;
drop policy if exists audit_logs_staff_read on public.audit_logs;

create policy audit_logs_superadmin_read on public.audit_logs
  for select to authenticated using ((select public.is_superadmin()));
