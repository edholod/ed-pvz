create or replace function public.edpvz_wb_public_catalog(p_city text default '', p_after bigint default 0)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  city text := lower(btrim(coalesce(p_city, '')));
  cursor_id bigint := greatest(coalesce(p_after,0),0);
begin
  if city = '' then
    return query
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
    from public.edpvz_wb_directory d
    where d.wb_id > cursor_id and d.missing_since is null
    order by d.wb_id limit 25;
  elsif char_length(city) between 2 and 100 then
    return query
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
    from public.edpvz_wb_directory d
    where d.missing_since is null
      and public.edpvz_wb_address_localities(d.address) @> array[city]
      and d.wb_id > cursor_id
    order by d.wb_id + 0 limit 25;
  end if;
end
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint) to anon, authenticated;
