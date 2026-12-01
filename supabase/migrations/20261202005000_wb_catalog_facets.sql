create materialized view public.edpvz_wb_catalog_point_filters as
select d.wb_id, d.details->>'schedule' as schedule,
  d.details->>'fitting_rooms' as rooms, d.details->>'rating' as rating,
  d.details->>'delivery_radius_raw' as radius
from public.edpvz_wb_directory d
where d.missing_since is null;
create unique index edpvz_wb_catalog_point_filters_id on public.edpvz_wb_catalog_point_filters(wb_id);
create index edpvz_wb_filter_schedule on public.edpvz_wb_catalog_point_filters(schedule,wb_id);
create index edpvz_wb_filter_rooms on public.edpvz_wb_catalog_point_filters(rooms,wb_id);
create index edpvz_wb_filter_rating on public.edpvz_wb_catalog_point_filters(rating,wb_id);
create index edpvz_wb_filter_radius on public.edpvz_wb_catalog_point_filters(radius,wb_id);
revoke all on public.edpvz_wb_catalog_point_filters from public, anon, authenticated;

create materialized view public.edpvz_wb_catalog_filter_options as
select 1 as id, jsonb_build_object(
  'schedule', coalesce(jsonb_agg(distinct schedule) filter(where schedule is not null),'[]'::jsonb),
  'rooms', coalesce(jsonb_agg(distinct rooms) filter(where rooms ~ '^[0-9]+$'),'[]'::jsonb),
  'rating', coalesce(jsonb_agg(distinct rating) filter(where rating ~ '^[0-9]+([.][0-9]+)?$' and rating <> '0'),'[]'::jsonb),
  'radius', coalesce(jsonb_agg(distinct radius) filter(where radius ~ '^[0-9]+$'),'[]'::jsonb)
) as options
from public.edpvz_wb_catalog_point_filters;
create unique index edpvz_wb_catalog_filter_options_id on public.edpvz_wb_catalog_filter_options(id);
revoke all on public.edpvz_wb_catalog_filter_options from public, anon, authenticated;

create function public.edpvz_wb_public_filters()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select options from public.edpvz_wb_catalog_filter_options where id=1
$$;
revoke all on function public.edpvz_wb_public_filters() from public;
grant execute on function public.edpvz_wb_public_filters() to anon, authenticated;

select cron.schedule('edpvz-wb-catalog-filters-daily','21 1 * * *',
  'refresh materialized view concurrently public.edpvz_wb_catalog_point_filters; refresh materialized view concurrently public.edpvz_wb_catalog_filter_options;');
