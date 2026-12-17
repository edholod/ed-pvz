create function public.ed_wb_directory() returns jsonb language sql stable security definer set search_path='' as $$
 with permitted as materialized (select j->>'id' org from jsonb_array_elements(public.edpvz_dispute_owner_access('list')) j)
 select coalesce(jsonb_agg(jsonb_build_object('org',o.research_id,'name',o.name_exact,'point',p.wb_point_id,'address',p.address_observed,'admin',o.owner_id=auth.uid()) order by o.name_exact,p.wb_point_id),'[]'::jsonb)
 from public.edpvz_dispute_points p join public.edpvz_dispute_organizations o on o.owner_id=p.owner_id and p.organization_research_id=o.research_id
 where o.is_active and o.owner_id='0f75065b-2b26-4a87-bf26-005f5a2284d4' and auth.uid() is not null and (auth.uid()=o.owner_id or o.research_id in(select org from permitted))
$$;
revoke all on function public.ed_wb_directory() from public,anon;
grant execute on function public.ed_wb_directory() to authenticated;
notify pgrst,'reload schema';