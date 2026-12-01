create extension if not exists pg_trgm with schema extensions;

create table public.edpvz_wb_directory (
  wb_id bigint primary key,
  country text,
  address text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  source text not null check (source in ('fr', 'frn')),
  details jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  missing_since timestamptz
);
create index edpvz_wb_directory_address on public.edpvz_wb_directory
  using gin (address extensions.gin_trgm_ops);

create table public.edpvz_wb_directory_history (
  id bigint generated always as identity primary key,
  wb_id bigint not null references public.edpvz_wb_directory,
  changed_at timestamptz not null default now(),
  previous jsonb not null,
  current_values jsonb not null
);
create index edpvz_wb_directory_history_lookup on public.edpvz_wb_directory_history (wb_id, changed_at desc);

create table public.edpvz_wb_directory_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources jsonb,
  totals jsonb,
  error text
);

alter table public.edpvz_wb_directory enable row level security;
alter table public.edpvz_wb_directory_history enable row level security;
alter table public.edpvz_wb_directory_runs enable row level security;
revoke all on public.edpvz_wb_directory, public.edpvz_wb_directory_history,
  public.edpvz_wb_directory_runs from anon, authenticated;

create function public.edpvz_search_wb_directory(p_query text)
returns setof public.edpvz_wb_directory
language plpgsql stable security definer
set search_path = ''
as $$
declare
  query text := btrim(p_query);
begin
  if query is null or char_length(query) not between 3 and 160 then
    return;
  end if;
  if query ~ '^[0-9]{1,15}$' then
    return query select d.* from public.edpvz_wb_directory d
      where d.wb_id = query::bigint;
  else
    return query select d.* from public.edpvz_wb_directory d
      where d.missing_since is null
        and d.address ilike '%' || replace(replace(replace(query, chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
      order by d.address, d.wb_id limit 20;
  end if;
end
$$;
revoke all on function public.edpvz_search_wb_directory(text) from public, anon;
grant execute on function public.edpvz_search_wb_directory(text) to authenticated;
