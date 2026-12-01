create function public.edpvz_wb_daily_openings()
returns table (snapshot_date date, added integer, today boolean)
language sql stable security definer set search_path = ''
as $$
  select (r.started_at at time zone 'Europe/Moscow')::date,
         (r.totals->>'added')::integer,
         (r.started_at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date
  from public.edpvz_wb_directory_runs r
  where r.finished_at is not null and r.error is null
    and r.totals @> '{"automatic":true}'::jsonb
    and jsonb_typeof(r.totals->'added') = 'number'
  order by r.finished_at desc, r.id desc
  limit 1
$$;
revoke all on function public.edpvz_wb_daily_openings() from public;
grant execute on function public.edpvz_wb_daily_openings() to anon, authenticated;
