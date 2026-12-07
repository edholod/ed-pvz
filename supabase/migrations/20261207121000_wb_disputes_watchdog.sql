-- Wake the existing worker only while a sync is due, queued or in progress.
select cron.schedule('edpvz-wb-disputes-watchdog', '*/4 * * * *', $watchdog$
  with retry as (
    update public.edpvz_dispute_sync_control as c
    set next_due_at = now()
    from public.edpvz_dispute_sync_runs as r
    where r.id = c.active_run
      and r.owner_id = c.owner_id
      and r.status = 'partial'
      and c.last_state = 'partial'
      and c.lease_until is null
      and c.next_due_at > now()
      and r.finished_at <= now() - interval '15 minutes'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(r.report->'sections', '[]'::jsonb)) as section
        where section->>'state' in ('drawer_timeout', 'unavailable', 'partial')
      )
      and not exists (
        select 1 from public.edpvz_dispute_sync_runs as prior
        where prior.owner_id = r.owner_id
          and prior.started_at < r.started_at
          and prior.started_at >= date_bin(
            interval '3 hours', r.started_at, timestamptz '2000-01-01 00:17:00+00'
          )
      )
      and now() < date_bin(
        interval '3 hours', r.started_at, timestamptz '2000-01-01 00:17:00+00'
      ) + interval '3 hours'
    returning c.owner_id
  )
  select net.http_get(
    url := 'https://ed-pvz-wb-login.onrender.com/healthz',
    timeout_milliseconds := 90000
  )
  where exists (select 1 from retry)
     or exists (
       select 1 from public.edpvz_dispute_sync_control as c
       where c.requested_at > coalesce(c.handled_request_at, '-infinity'::timestamptz)
          or exists (
            select 1 from public.edpvz_dispute_sync_runs as r
            where r.id = c.active_run and r.owner_id = c.owner_id and r.status = 'running'
          )
          or (
            c.last_state is distinct from 'blocked'
            and c.last_state is distinct from 'authentication_required'
            and c.next_due_at <= now()
          )
     );
$watchdog$);
