create function public.edpvz_wb_public_catalog(p_city text default '', p_after bigint default 0)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language sql stable security definer set search_path = ''
as $$
  with filter as (
    select lower(btrim(coalesce(p_city, ''))) as city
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
  from public.edpvz_wb_directory d cross join filter f
  where d.wb_id > greatest(coalesce(p_after,0),0)
    and d.missing_since is null and char_length(f.city) <= 100
    and (f.city = '' or (
      d.address ilike '%' || replace(replace(replace(f.city, chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
      and exists (
        select from regexp_split_to_table(lower(d.address), ',') as part
        where btrim(regexp_replace(btrim(split_part(part, '(', 1)), '^(г(ород|\.)|с(ело|\.)|пос(ёлок|елок|\.)|п\.|деревня|д\.|пгт\.?)\s*', '')) = f.city
      )
    ))
  order by d.wb_id
  limit 25
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint) to anon, authenticated;
