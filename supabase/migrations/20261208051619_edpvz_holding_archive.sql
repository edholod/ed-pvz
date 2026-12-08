create table public.edpvz_holding_archive (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_key text not null check (char_length(entry_key) between 1 and 1024),
  archived boolean not null,
  primary key (user_id, entry_key)
);
alter table public.edpvz_holding_archive enable row level security;
revoke all on public.edpvz_holding_archive from public, anon, authenticated;
grant select, insert, update on public.edpvz_holding_archive to authenticated;
create policy holding_archive_read on public.edpvz_holding_archive for select to authenticated using ((select auth.uid()) = user_id);
create policy holding_archive_insert on public.edpvz_holding_archive for insert to authenticated with check ((select auth.uid()) = user_id);
create policy holding_archive_update on public.edpvz_holding_archive for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
