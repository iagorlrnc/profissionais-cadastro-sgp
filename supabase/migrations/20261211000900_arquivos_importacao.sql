-- Histórico de importações: nome de quem importou e arquivos guardados para download
-- (a planilha enviada e a planilha de inconsistências).
--
-- Os arquivos ficam no bucket PRIVADO "importacoes", em <rede>/<importação>/planilha.xlsx e
-- <rede>/<importação>/inconsistencias.xlsx. A planilha enviada contém dados pessoais: só os usuários
-- da própria rede baixam (o superadministrador não). Ninguém altera nem apaga os arquivos pelo app.
-- Reexecutável.

alter table public.import_history
  add column if not exists user_name text,
  add column if not exists file_path text,
  add column if not exists inconsistencias_path text,
  add column if not exists inconsistencias_total integer not null default 0;

comment on column public.import_history.user_name is 'Nome do usuário que fez a importação (cadastro de usuários).';
comment on column public.import_history.file_path is 'Planilha enviada, no bucket privado importacoes.';
comment on column public.import_history.inconsistencias_path is 'Planilha de inconsistências (linha, coluna e problema), no bucket privado importacoes.';
comment on column public.import_history.inconsistencias_total is 'Quantidade de inconsistências registradas na planilha de inconsistências.';

update public.import_history h
   set user_name = a.full_name
  from public.admin_users a
 where a.user_id = h.user_id and h.user_name is null;

create or replace function private.import_history_network()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.network_id := coalesce(new.network_id, public.current_network_id());
  new.user_name := coalesce(new.user_name, (select a.full_name from public.admin_users a where a.user_id = new.user_id));
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Bucket privado (até 25 MB por arquivo, somente XLSX)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('importacoes', 'importacoes', false, 26214400,
        array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists importacoes_network_read on storage.objects;
create policy importacoes_network_read on storage.objects
  for select to authenticated using (
    bucket_id = 'importacoes'
    and (select public.is_staff())
    and not (select public.is_superadmin())
    and (storage.foldername(name))[1] = (select public.current_network_id())::text);

-- Envio só para uma importação do próprio usuário, na própria rede, com os dois nomes de arquivo previstos
drop policy if exists importacoes_owner_insert on storage.objects;
create policy importacoes_owner_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'importacoes'
    and (select public.is_staff())
    and not (select public.is_superadmin())
    and (storage.foldername(name))[1] = (select public.current_network_id())::text
    and storage.filename(name) in ('planilha.xlsx', 'inconsistencias.xlsx')
    and array_length(storage.foldername(name), 1) = 2
    and exists (
      select 1 from public.import_history h
       where h.id::text = (storage.foldername(name))[2]
         and h.user_id = (select auth.uid())
         and h.network_id = (select public.current_network_id())));

-- -----------------------------------------------------------------------------
-- Registra no histórico os arquivos enviados (só os que existem no bucket; não sobrescreve)
-- -----------------------------------------------------------------------------
create or replace function public.register_import_files(p_import_id uuid, p_inconsistencias_total integer default 0)
returns public.import_history
language plpgsql security definer set search_path = '' as $$
declare
  v_net uuid := private.require_network();
  v_hist public.import_history;
  v_dir text;
begin
  select * into v_hist from public.import_history h
   where h.id = p_import_id and h.user_id = auth.uid() and h.network_id = v_net;
  if not found then
    raise exception 'Importação não encontrada.' using errcode = 'P0002';
  end if;
  v_dir := v_net::text || '/' || p_import_id::text || '/';

  update public.import_history h set
    file_path = coalesce(h.file_path,
      (select o.name from storage.objects o where o.bucket_id = 'importacoes' and o.name = v_dir || 'planilha.xlsx')),
    inconsistencias_path = coalesce(h.inconsistencias_path,
      (select o.name from storage.objects o where o.bucket_id = 'importacoes' and o.name = v_dir || 'inconsistencias.xlsx')),
    inconsistencias_total = case when h.inconsistencias_path is null then greatest(coalesce(p_inconsistencias_total, 0), 0)
                                 else h.inconsistencias_total end
   where h.id = p_import_id
  returning * into v_hist;
  return v_hist;
end $$;

revoke all on function public.register_import_files(uuid, integer) from public, anon;
grant execute on function public.register_import_files(uuid, integer) to authenticated;
