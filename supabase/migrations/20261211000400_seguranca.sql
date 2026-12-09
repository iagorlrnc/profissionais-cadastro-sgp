-- =============================================================================
-- Row Level Security — todas as tabelas
--   * Público (anon): leitura de domínios, UFs/municípios, redes ativas, instituições
--     ativas e configurações públicas. Cadastro somente pela RPC submit_public_registration.
--   * Administradores e operadores: somente a própria rede.
--   * Superadmin: todas as redes; únicas escritas em redes, tabelas auxiliares e
--     configurações da plataforma; único leitor do histórico de alterações.
-- =============================================================================

alter table public.lookup_domains     enable row level security;
alter table public.lookup_tables      enable row level security;
alter table public.ibge_ufs           enable row level security;
alter table public.ibge_municipios    enable row level security;
alter table public.networks           enable row level security;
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
-- Histórico e importações só são gravados pelas funções do sistema
revoke insert, update, delete, truncate on public.audit_logs from authenticated;
revoke insert, update, delete, truncate on public.import_history from authenticated;
grant select on public.networks to anon, authenticated;
grant insert, update, delete on public.networks to authenticated;

-- -----------------------------------------------------------------------------
-- lookup_domains
-- -----------------------------------------------------------------------------
create policy lookup_domains_read on public.lookup_domains
  for select to anon, authenticated using (true);

-- -----------------------------------------------------------------------------
-- lookup_tables
-- -----------------------------------------------------------------------------
create policy lookup_tables_read on public.lookup_tables
  for select to anon, authenticated using (active or public.is_staff());
create policy lookup_tables_superadmin_insert on public.lookup_tables
  for insert to authenticated with check ((select public.is_superadmin()));
create policy lookup_tables_superadmin_update on public.lookup_tables
  for update to authenticated using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
create policy lookup_tables_superadmin_delete on public.lookup_tables
  for delete to authenticated using ((select public.is_superadmin()));

-- -----------------------------------------------------------------------------
-- ibge_ufs
-- -----------------------------------------------------------------------------
create policy ibge_ufs_read on public.ibge_ufs
  for select to anon, authenticated using (true);

-- -----------------------------------------------------------------------------
-- ibge_municipios
-- -----------------------------------------------------------------------------
create policy ibge_municipios_read on public.ibge_municipios
  for select to anon, authenticated using (true);
create policy ibge_municipios_admin_insert on public.ibge_municipios
  for insert to authenticated with check (public.is_admin());
create policy ibge_municipios_admin_update on public.ibge_municipios
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ibge_municipios_admin_delete on public.ibge_municipios
  for delete to authenticated using (public.is_admin());

-- -----------------------------------------------------------------------------
-- networks
-- -----------------------------------------------------------------------------
create policy networks_read on public.networks
  for select to anon, authenticated
  using (active or (select public.is_superadmin()) or id = (select public.current_network_id()));
create policy networks_superadmin_insert on public.networks
  for insert to authenticated with check ((select public.is_superadmin()));
create policy networks_update on public.networks
  for update to authenticated
  using ((select public.is_superadmin()) or (id = (select public.current_network_id()) and (select public.is_admin())))
  with check ((select public.is_superadmin()) or (id = (select public.current_network_id()) and (select public.is_admin())));
create policy networks_superadmin_delete on public.networks
  for delete to authenticated using ((select public.is_superadmin()));

-- -----------------------------------------------------------------------------
-- admin_users
-- -----------------------------------------------------------------------------
create policy admin_users_read on public.admin_users
  for select to authenticated using (
    user_id = auth.uid() or (select public.is_superadmin())
    or ((select public.is_admin()) and network_id = (select public.current_network_id())));
create policy admin_users_insert on public.admin_users
  for insert to authenticated with check (
    (select public.is_superadmin())
    or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));
create policy admin_users_update on public.admin_users
  for update to authenticated
  using ((select public.is_superadmin())
         or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())))
  with check ((select public.is_superadmin())
         or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));
create policy admin_users_delete on public.admin_users
  for delete to authenticated using (
    (select public.is_superadmin())
    or ((select public.is_admin()) and role <> 'superadmin' and network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- institutions
-- -----------------------------------------------------------------------------
create policy institutions_public_read on public.institutions
  for select to anon using (active and nome is not null);
create policy institutions_staff_read on public.institutions
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_staff_insert on public.institutions
  for insert to authenticated with check (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_staff_update on public.institutions
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy institutions_admin_delete on public.institutions
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- professionals
-- -----------------------------------------------------------------------------
create policy professionals_network_read on public.professionals
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy professionals_network_insert on public.professionals
  for insert to authenticated with check (network_id = (select public.current_network_id()));
create policy professionals_network_update on public.professionals
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy professionals_network_delete on public.professionals
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- professional_links
-- -----------------------------------------------------------------------------
create policy links_network_read on public.professional_links
  for select to authenticated using (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_insert on public.professional_links
  for insert to authenticated with check (
    (select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_update on public.professional_links
  for update to authenticated
  using ((select public.is_superadmin()) or network_id = (select public.current_network_id()))
  with check ((select public.is_superadmin()) or network_id = (select public.current_network_id()));
create policy links_network_delete on public.professional_links
  for delete to authenticated using (
    (select public.is_admin()) and ((select public.is_superadmin()) or network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- audit_logs
-- -----------------------------------------------------------------------------
create policy audit_logs_superadmin_read on public.audit_logs
  for select to authenticated using ((select public.is_superadmin()));

-- -----------------------------------------------------------------------------
-- import_history
-- -----------------------------------------------------------------------------
create policy import_history_network_read on public.import_history
  for select to authenticated using (
    (select public.is_superadmin())
    or ((select public.is_staff()) and network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- system_settings
-- -----------------------------------------------------------------------------
create policy settings_public_read on public.system_settings
  for select to anon using (is_public);
create policy settings_read on public.system_settings
  for select to authenticated using (is_public or public.is_staff());
create policy settings_superadmin_insert on public.system_settings
  for insert to authenticated with check ((select public.is_superadmin()));
create policy settings_superadmin_update on public.system_settings
  for update to authenticated using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
create policy settings_superadmin_delete on public.system_settings
  for delete to authenticated using ((select public.is_superadmin()));
