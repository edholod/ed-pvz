create function public.edpvz_wb_public_catalog(p_city text, p_after bigint,p_address text,p_filters jsonb)
returns table (wb_id bigint, address text, country text, latitude double precision, longitude double precision, details jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  city text := lower(btrim(coalesce(p_city,'')));
  address_query text := lower(btrim(coalesce(p_address,'')));
  terms text[];
  longest text;
  sql_query text := $query$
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
    from public.edpvz_wb_catalog_point_filters f
    join public.edpvz_wb_directory d on d.wb_id=f.wb_id
    where d.missing_since is null and f.wb_id > $1
$query$;
begin
  if coalesce(p_filters,'{}'::jsonb) = '{}'::jsonb then
    return query select * from public.edpvz_wb_public_catalog(p_city,p_after,p_address);
    return;
  end if;
  if char_length(city)>100 or char_length(address_query)>160 or pg_column_size(p_filters)>8192 then return; end if;
  if p_filters ? 'schedule' then sql_query := sql_query || ' and f.schedule = ($2->>''schedule'')'; end if;
  if p_filters ? 'rooms' then sql_query := sql_query || ' and f.rooms = ($2->>''rooms'')'; end if;
  if p_filters ? 'rating' then sql_query := sql_query || ' and f.rating = ($2->>''rating'')'; end if;
  if p_filters ? 'radius' then sql_query := sql_query || ' and f.radius = ($2->>''radius'')'; end if;
  if city <> '' then
    sql_query := sql_query || ' and exists (select from public.edpvz_wb_catalog_localities l where l.wb_id=f.wb_id and l.city=$3)';
  end if;
  if address_query <> '' then
    select array_agg(term), (array_agg(term order by char_length(term) desc))[1] into terms,longest
    from regexp_split_to_table(address_query,'[^[:alnum:]]+') term
    where term not in ('','ул','улица','д','дом','г','город','к','корп','корпус','проспект','пер','переулок','ш','шоссе','наб','набережная','стр','строение');
    if longest is null or char_length(longest)<3 then return; end if;
    sql_query := sql_query || $address$
      and d.address ilike '%' || $4 || '%'
      and not exists (select from unnest($5) term where
        case when term ~ '^[0-9]+$'
          then lower(d.address) !~ ('(^|[^0-9])' || term || '([^0-9]|$)')
          else strpos(lower(d.address),term)=0 end)
$address$;
  end if;
  return query execute sql_query || ' order by f.wb_id limit 25'
    using greatest(coalesce(p_after,0),0),p_filters,city,longest,terms;
end
$$;
revoke all on function public.edpvz_wb_public_catalog(text,bigint,text,jsonb) from public;
grant execute on function public.edpvz_wb_public_catalog(text,bigint,text,jsonb) to anon, authenticated;
