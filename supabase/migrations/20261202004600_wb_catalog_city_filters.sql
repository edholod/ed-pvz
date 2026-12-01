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
    from public.edpvz_wb_catalog_localities l join public.edpvz_wb_directory d using (wb_id)
    where d.missing_since is null
      and l.city = lower(btrim(coalesce(p_city,'')))
      and d.wb_id > cursor_id
    order by l.wb_id limit 25;
  end if;
end
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint) to anon, authenticated;

create or replace function public.edpvz_wb_public_catalog(p_city text, p_after bigint, p_address text)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  city text := lower(btrim(coalesce(p_city,'')));
  query text := lower(btrim(coalesce(p_address,'')));
  terms text[];
  longest text;
  candidate_ids bigint[];
begin
  if query = '' then
    return query select * from public.edpvz_wb_public_catalog(p_city,p_after);
    return;
  end if;
  if char_length(query) > 160 or char_length(city) > 100 then return; end if;
  select array_agg(term), (array_agg(term order by char_length(term) desc))[1]
    into terms,longest
  from regexp_split_to_table(query, '[^[:alnum:]]+') term
  where term not in ('','ул','улица','д','дом','г','город','к','корп','корпус','проспект','пер','переулок','ш','шоссе','наб','набережная','стр','строение');
  if longest is null or char_length(longest) < 3 then return; end if;
  with nearby as materialized (
    select d.wb_id,d.address,d.missing_since
    from public.edpvz_wb_directory d
    where d.wb_id > greatest(coalesce(p_after,0),0) and d.missing_since is null
    order by d.wb_id limit 1500
  )
  select array(select d.wb_id from nearby d
    where d.missing_since is null and d.wb_id > greatest(coalesce(p_after,0),0)
      and d.address ilike '%' || longest || '%'
      and (city = '' or exists (select 1 from public.edpvz_wb_catalog_localities l where l.wb_id=d.wb_id and l.city=lower(btrim(coalesce(p_city,'')))))
      and not exists (
        select from unnest(terms) term
        where case when term ~ '^[0-9]+$'
          then lower(d.address) !~ ('(^|[^0-9])' || term || '([^0-9]|$)')
          else strpos(lower(d.address),term) = 0 end
      )
    order by d.wb_id limit 25) into candidate_ids;
  if cardinality(candidate_ids) = 25 then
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
    where d.wb_id = any(candidate_ids)
    order by d.wb_id;
    return;
  end if;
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
    where d.missing_since is null and d.wb_id > greatest(coalesce(p_after,0),0)
      and d.address ilike '%' || longest || '%'
      and (city = '' or exists (select 1 from public.edpvz_wb_catalog_localities l where l.wb_id=d.wb_id and l.city=lower(btrim(coalesce(p_city,'')))))
      and not exists (
        select from unnest(terms) term
        where case when term ~ '^[0-9]+$'
          then lower(d.address) !~ ('(^|[^0-9])' || term || '([^0-9]|$)')
          else strpos(lower(d.address),term) = 0 end
      )
    order by d.wb_id + 0 limit 25;
end
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint,text) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint,text) to anon, authenticated;
