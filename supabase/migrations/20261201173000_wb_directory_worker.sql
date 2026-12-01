create role edpvz_wb_directory_worker nologin;
grant connect, temporary on database postgres to edpvz_wb_directory_worker;
grant usage on schema public to edpvz_wb_directory_worker;
grant select, insert, update on public.edpvz_wb_directory, public.edpvz_wb_directory_runs to edpvz_wb_directory_worker;
grant insert on public.edpvz_wb_directory_history to edpvz_wb_directory_worker;
grant usage on sequence public.edpvz_wb_directory_runs_id_seq, public.edpvz_wb_directory_history_id_seq to edpvz_wb_directory_worker;

create policy edpvz_wb_directory_worker_read on public.edpvz_wb_directory
  for select to edpvz_wb_directory_worker using (true);
create policy edpvz_wb_directory_worker_insert on public.edpvz_wb_directory
  for insert to edpvz_wb_directory_worker with check (true);
create policy edpvz_wb_directory_worker_update on public.edpvz_wb_directory
  for update to edpvz_wb_directory_worker using (true) with check (true);
create policy edpvz_wb_directory_worker_runs on public.edpvz_wb_directory_runs
  for all to edpvz_wb_directory_worker using (true) with check (true);
create policy edpvz_wb_directory_worker_history on public.edpvz_wb_directory_history
  for insert to edpvz_wb_directory_worker with check (true);
