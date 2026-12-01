create table public.edpvz_marketplace_directory (
  market text not null check (market = 'ozon'),
  external_id text not null check (external_id ~ '^[0-9]{3,15}$'),
  object_type text not null default 'unknown',
  address text,
  country text,
  region text,
  locality text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  source text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  missing_since timestamptz,
  primary key (market, external_id),
  check ((latitude is null) = (longitude is null))
);
create index edpvz_marketplace_directory_address on public.edpvz_marketplace_directory
  using gin (address extensions.gin_trgm_ops);
create index edpvz_marketplace_directory_locality on public.edpvz_marketplace_directory (market, country, region, locality);
create index edpvz_marketplace_directory_coordinates on public.edpvz_marketplace_directory (market, latitude, longitude);

create table public.edpvz_marketplace_directory_history (
  id bigint generated always as identity primary key,
  market text not null,
  external_id text not null,
  changed_at timestamptz not null default now(),
  previous jsonb not null,
  current_values jsonb not null,
  foreign key (market, external_id) references public.edpvz_marketplace_directory (market, external_id)
);
create index edpvz_marketplace_directory_history_lookup on public.edpvz_marketplace_directory_history (market, external_id, changed_at desc);

alter table public.edpvz_marketplace_directory enable row level security;
alter table public.edpvz_marketplace_directory_history enable row level security;
revoke all on public.edpvz_marketplace_directory, public.edpvz_marketplace_directory_history from public, anon, authenticated;

create function public.edpvz_record_marketplace_directory_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.edpvz_marketplace_directory_history (market, external_id, previous, current_values)
  values (new.market, new.external_id, to_jsonb(old) - 'last_seen_at', to_jsonb(new) - 'last_seen_at');
  return new;
end $$;
revoke all on function public.edpvz_record_marketplace_directory_change() from public, anon, authenticated;
create trigger edpvz_marketplace_directory_history_trigger
after update on public.edpvz_marketplace_directory for each row
when ((to_jsonb(old) - 'last_seen_at') is distinct from (to_jsonb(new) - 'last_seen_at'))
execute function public.edpvz_record_marketplace_directory_change();

create function public.edpvz_search_marketplace_directory(p_market text, p_query text, p_page integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  query text := btrim(p_query);
  point_id text;
begin
  if query is null or char_length(query) not between 3 and 160 then return; end if;
  if p_market = 'wb' then
    if p_page = 0 then
      return query select to_jsonb(d) from public.edpvz_search_wb_directory(query) d;
    end if;
  elsif p_market = 'ozon' then
    if query ~ '^[0-9]+(-[0-9]+)*$' then
      point_id := replace(query, '-', '');
      return query select to_jsonb(d) from public.edpvz_marketplace_directory d
        where d.market = p_market and d.external_id = point_id;
    elsif p_page between 0 and 100 then
      return query select to_jsonb(d) from public.edpvz_marketplace_directory d
        where d.market = p_market and d.missing_since is null
          and d.address ilike '%' || replace(replace(replace(query, chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
        order by d.address, d.external_id limit 20 offset (p_page * 20);
    end if;
  end if;
end $$;
revoke all on function public.edpvz_search_marketplace_directory(text,text,integer) from public, anon;
grant execute on function public.edpvz_search_marketplace_directory(text,text,integer) to authenticated;
