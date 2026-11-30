do $$
declare
 definition text := pg_get_functiondef('public.edpvz_dispute_sync_commit(jsonb)'::regprocedure);
 previous_assignment text := 'needs_attention=needs_attention or attention';
 new_assignment text := $assignment$needs_attention=case
     when (
      select entry->>'author_role'
      from jsonb_array_elements(item->'messages') with ordinality as e(entry, position)
      where entry->>'author_role' in ('user','wb_support')
      order by position desc limit 1
     )='user' then false
     else needs_attention or attention
    end$assignment$;
begin
 if strpos(definition,previous_assignment)=0 then
  raise exception 'Expected WB ticket attention assignment is missing';
 end if;
 execute replace(definition,previous_assignment,new_assignment);
end $$;

update public.edpvz_dispute_tickets t
set needs_attention=false
where t.needs_attention and t.history_complete
 and (
  select m.author_role
  from unnest(t.message_order) with ordinality as e(source_message_id, position)
  join public.edpvz_dispute_ticket_messages m
   on m.ticket_id=t.id and m.source_message_id=e.source_message_id and m.is_current
  where m.author_role in ('user','wb_support')
  order by e.position desc limit 1
 )='user';
