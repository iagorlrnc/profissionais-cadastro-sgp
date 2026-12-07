-- =============================================================================
-- Row Level Security — todas as tabelas
-- Público (anon): apenas leitura de domínios, UFs/municípios, instituições
-- ativas e configurações públicas. Inserção de cadastros somente pela função
-- controlada public.submit_public_registration.
-- =============================================================================

alter table public.lookup_domains     enable row level security;
alter table public.lookup_tables      enable row level security;
alter table public.ibge_ufs           enable row level security;
alter table public.ibge_municipios    enable row level security;
alter table public.admin_users        enable row level security;
alter table public.institutions       enable row level security;
alter table public.professionals      enable row level security;
alter table public.professional_links enable row level security;
alter table public.audit_logs         enable row level security;
alter table public.import_history     enable row level security;
alter table public.system_settings    enable row level security;

-- Defesa em profundidade: o papel anônimo não tem privilégios sobre dados pessoais
revoke all on public.professionals, public.professional_links, public.audit_logs,
              public.import_history, public.admin_users from anon;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;
revoke insert, update, delete, truncate on public.import_history from authenticated;

-- Domínios ----------------------------------------------------------------------
create policy lookup_domains_read on public.lookup_domains
  for select to anon, authenticated using (true);

create policy lookup_tables_read on public.lookup_tables
  for select to anon, authenticated using (active or public.is_staff());
create policy lookup_tables_admin_insert on public.lookup_tables
  for insert to authenticated with check (public.is_admin());
create policy lookup_tables_admin_update on public.lookup_tables
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy lookup_tables_admin_delete on public.lookup_tables
  for delete to authenticated using (public.is_admin());

-- IBGE --------------------------------------------------------------------------
create policy ibge_ufs_read on public.ibge_ufs
  for select to anon, authenticated using (true);

create policy ibge_municipios_read on public.ibge_municipios
  for select to anon, authenticated using (true);
create policy ibge_municipios_admin_insert on public.ibge_municipios
  for insert to authenticated with check (public.is_admin());
create policy ibge_municipios_admin_update on public.ibge_municipios
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ibge_municipios_admin_delete on public.ibge_municipios
  for delete to authenticated using (public.is_admin());

-- Usuários administrativos ------------------------------------------------------
create policy admin_users_read on public.admin_users
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy admin_users_admin_insert on public.admin_users
  for insert to authenticated with check (public.is_admin());
create policy admin_users_admin_update on public.admin_users
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_users_admin_delete on public.admin_users
  for delete to authenticated using (public.is_admin());

-- Instituições ------------------------------------------------------------------
create policy institutions_public_read on public.institutions
  for select to anon using (active and nome is not null);
create policy institutions_staff_read on public.institutions
  for select to authenticated using (public.is_staff() or (active and nome is not null));
create policy institutions_staff_insert on public.institutions
  for insert to authenticated with check (public.is_staff());
create policy institutions_staff_update on public.institutions
  for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy institutions_admin_delete on public.institutions
  for delete to authenticated using (public.is_admin());

-- Profissionais -----------------------------------------------------------------
create policy professionals_staff_read on public.professionals
  for select to authenticated using (public.is_staff());
create policy professionals_staff_insert on public.professionals
  for insert to authenticated with check (public.is_staff());
create policy professionals_staff_update on public.professionals
  for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy professionals_admin_delete on public.professionals
  for delete to authenticated using (public.is_admin());

-- Vínculos ----------------------------------------------------------------------
create policy links_staff_read on public.professional_links
  for select to authenticated using (public.is_staff());
create policy links_staff_insert on public.professional_links
  for insert to authenticated with check (public.is_staff());
create policy links_staff_update on public.professional_links
  for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy links_admin_delete on public.professional_links
  for delete to authenticated using (public.is_admin());

-- Auditoria e importações (somente leitura; gravação apenas por funções do backend)
create policy audit_logs_staff_read on public.audit_logs
  for select to authenticated using (public.is_staff());
create policy import_history_staff_read on public.import_history
  for select to authenticated using (public.is_staff());

-- Configurações -----------------------------------------------------------------
create policy settings_public_read on public.system_settings
  for select to anon using (is_public);
create policy settings_read on public.system_settings
  for select to authenticated using (is_public or public.is_staff());
create policy settings_admin_insert on public.system_settings
  for insert to authenticated with check (public.is_admin());
create policy settings_admin_update on public.system_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy settings_admin_delete on public.system_settings
  for delete to authenticated using (public.is_admin());

-- Funções usadas nas políticas
revoke execute on function public.current_staff_role(), public.is_staff(), public.is_admin() from public;
grant execute on function public.current_staff_role(), public.is_staff(), public.is_admin() to anon, authenticated;
