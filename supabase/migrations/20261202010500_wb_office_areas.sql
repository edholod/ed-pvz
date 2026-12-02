create table public.edpvz_wb_office_areas (
  wb_id bigint primary key references public.edpvz_wb_directory(wb_id),
  map_area numeric not null check (map_area > 0),
  map_latitude double precision not null,
  map_longitude double precision not null,
  distance_m numeric not null check (distance_m between 0 and 50),
  verified_at timestamptz not null default now()
);
alter table public.edpvz_wb_office_areas enable row level security;
revoke all on public.edpvz_wb_office_areas from public, anon, authenticated;

create function public.edpvz_wb_public_catalog_with_area(p_city text, p_after bigint,p_address text,p_filters jsonb)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language sql stable security definer set search_path = ''
as $$
  select d.wb_id,d.address,d.country,d.latitude,d.longitude,
    d.details || case when a.wb_id is not null then jsonb_build_object('map_area',a.map_area) else '{}'::jsonb end
  from public.edpvz_wb_public_catalog(p_city,p_after,p_address,p_filters) d
  left join public.edpvz_wb_office_areas a on a.wb_id=d.wb_id
    and 111320 * sqrt(power(a.map_latitude-d.latitude,2)
      + power((a.map_longitude-d.longitude)*cos(radians(d.latitude)),2)) <= 50
  order by d.wb_id
$$;
revoke all on function public.edpvz_wb_public_catalog_with_area(text,bigint,text,jsonb) from public;
grant execute on function public.edpvz_wb_public_catalog_with_area(text,bigint,text,jsonb) to anon, authenticated;
