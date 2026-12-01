create or replace function public.edpvz_wb_public_catalog(p_city text default '', p_after bigint default 0)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language sql stable security definer set search_path = '' set enable_seqscan = off set jit = off
as $$
  with filter as (
    select lower(btrim(coalesce(p_city, ''))) as city
  ), candidates as materialized (
    select d.wb_id, d.address
    from public.edpvz_wb_directory d cross join filter f
    where char_length(f.city) between 2 and 100
      and d.wb_id > greatest(coalesce(p_after,0),0) and d.missing_since is null
      and d.address ilike '%' || replace(replace(replace(f.city, chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
  ), page as (
    (select d.wb_id from public.edpvz_wb_directory d cross join filter f
     where f.city = '' and d.wb_id > greatest(coalesce(p_after,0),0) and d.missing_since is null
     order by d.wb_id limit 25)
    union all
    (select c.wb_id from candidates c cross join filter f
     where strpos(', ' || lower(c.address) || ',', ', ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', г. ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', город ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', с. ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', п. ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', пгт ' || f.city || ',') > 0
        or strpos(', ' || lower(c.address) || ',', ', д. ' || f.city || ',') > 0
     order by c.wb_id limit 25)
  )
  select d.wb_id, d.address, d.country, d.latitude, d.longitude,
    jsonb_strip_nulls(jsonb_build_object(
      'rating', d.details->'rating', 'fitting_rooms', d.details->'fitting_rooms',
      'schedule', d.details->'schedule', 'schedule_raw', d.details->'schedule_raw',
      'holiday_schedule_raw', d.details->'holiday_schedule_raw',
      'utc_offset_hours', d.details->'utc_offset_hours', 'type_point', d.details->'type_point',
      'source_status', d.details->'source_status', 'express_delivery_limit_raw', d.details->'express_delivery_limit_raw',
      'currency_number', d.details->'currency_number', 'delivery_radius_raw', d.details->'delivery_radius_raw',
      'free_cells_raw', d.details->'free_cells_raw'
    ))
  from page join public.edpvz_wb_directory d using (wb_id)
  order by d.wb_id
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint) to anon, authenticated;
