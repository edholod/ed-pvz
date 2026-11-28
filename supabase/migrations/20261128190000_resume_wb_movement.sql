do $$
declare
 definition text := pg_get_functiondef('public.edpvz_dispute_sync_commit(jsonb)'::regprocedure);
 previous_return text := 'return jsonb_build_object(''claimed'',true,''run_id'',run,''include_financial'',';
 previous_raw text := 'else excluded.raw end,';
 replacement text := $raw$
      else excluded.raw end ||
      case when not (excluded.raw ? 'movement_attempted_at') and (edpvz_dispute_observations.raw ? 'movement_attempted_at')
        then jsonb_build_object('movement_attempted_at',edpvz_dispute_observations.raw->'movement_attempted_at')
        else '{}'::jsonb end,
 $raw$;
begin
 if strpos(definition,previous_return)=0 or strpos(definition,previous_raw)=0 then
  raise exception 'Unexpected WB sync function definition';
 end if;
 definition := replace(definition,previous_raw,replacement);
 definition := replace(definition,previous_return,$claim$
 return jsonb_build_object('claimed',true,'run_id',run,'movement_skip',
  case when (select financial_day is not null from public.edpvz_dispute_sync_runs where id=run)
     or coalesce(c.requested_at,'epoch') > coalesce(c.handled_request_at,'epoch')
  then coalesce((
   select jsonb_object_agg(scope_key,barcodes)
   from (
    select scope_key,jsonb_agg(barcode) barcodes
    from (
     select concat_ws(':',organization_research_id,wb_point_id,category,wb_state) scope_key,barcode
     from public.edpvz_dispute_observations
     where owner_id=own and is_current and wb_state in ('paid','withheld')
     group by 1,2
     having bool_and(
      (case when jsonb_typeof(raw->'movement')='array' then jsonb_array_length(raw->'movement')>0 else false end)
      or (case when jsonb_typeof(raw->'movement_attempted_at')='number'
           then (raw->>'movement_attempted_at')::numeric > extract(epoch from (now()-interval '48 hours'))*1000
           else false end)
     )
    ) completed
    group by scope_key
   ) per_scope
  ),'{}'::jsonb) else '{}'::jsonb end,
  'financial_order',coalesce((
   select jsonb_agg(organization order by last_attempt nulls first,organization)
   from (
    select o.research_id organization,max(s.last_attempt) last_attempt
    from public.edpvz_dispute_organizations o
    left join public.edpvz_dispute_sync_scopes s on s.owner_id=o.owner_id
      and split_part(s.scope,':',2)=o.research_id and split_part(s.scope,':',5) in ('withheld','paid')
    where o.owner_id=own and o.is_active
    group by o.research_id
   ) ordered
  ),'[]'::jsonb),
  'include_financial',
 $claim$);
 execute definition;
end $$;
