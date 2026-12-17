create table private.wb_local_feed(
 org text not null, point text not null, key_hash bytea not null unique,
 packed text, received timestamptz, primary key(org,point)
);
alter table private.wb_local_feed enable row level security;
revoke all on private.wb_local_feed from public,anon,authenticated;

create function public.ed_wb_local(p_org text,p_point text,p_action text default 'read')
returns jsonb language plpgsql security definer set search_path='' as $$
declare admin constant uuid:='0f75065b-2b26-4a87-bf26-005f5a2284d4'; k text; result jsonb;
begin
 if auth.uid() is null or not exists(
 select from public.edpvz_dispute_points p join public.edpvz_dispute_organizations o
 on o.owner_id=p.owner_id and p.organization_research_id=o.research_id
 where o.is_active and p.owner_id=admin and p.wb_point_id=p_point and o.research_id=p_org
 ) then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='read' then
 if auth.uid()<>admin and not exists(select from jsonb_array_elements(public.edpvz_dispute_owner_access('list')) j where j->>'id'=p_org)
 then raise exception 'forbidden' using errcode='42501'; end if;
 select jsonb_build_object('data',packed,'time',received) into result from private.wb_local_feed where org=p_org and point=p_point;
 return coalesce(result,'{}');
 end if;
 if auth.uid()<>admin then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='stop' then
 delete from private.wb_local_feed where org=p_org and point=p_point;return '{}'::jsonb;
 elsif p_action='issue' then
 k:=p_point||'.'||gen_random_uuid()::text||gen_random_uuid()::text;
 insert into private.wb_local_feed(org,point,key_hash) values(p_org,p_point,sha256(convert_to(k,'UTF8')))
 on conflict(org,point) do update set key_hash=excluded.key_hash;
 return jsonb_build_object('key',k);
 end if;
 raise exception 'invalid action';
end $$;
revoke all on function public.ed_wb_local(text,text,text) from public,anon;
grant execute on function public.ed_wb_local(text,text,text) to authenticated;
create function public.ed_wb_push(p_point text,p_key text,p_data text)
returns boolean language plpgsql security definer set search_path='' as $$
declare f private.wb_local_feed%rowtype;
begin
 if p_data is null or octet_length(p_data) not between 24 and 2000000 or length(p_key)>110 then return false;end if;
 select * into f from private.wb_local_feed where point=p_point and key_hash=sha256(convert_to(p_key,'UTF8')) for update;
 if not found or not exists(
 select from public.edpvz_dispute_points p join public.edpvz_dispute_organizations o on o.owner_id=p.owner_id and o.research_id=p.organization_research_id
 where o.is_active and p.owner_id='0f75065b-2b26-4a87-bf26-005f5a2284d4' and p.wb_point_id=p_point and o.research_id=f.org)
 then return false;end if;
 if f.packed=p_data then return true;end if;
 if f.received>now()-interval '30 seconds' then return false;end if;
 update private.wb_local_feed set packed=p_data,received=now() where point=p_point and org=f.org;
 return true;
end $$;
revoke all on function public.ed_wb_push(text,text,text) from public;
grant execute on function public.ed_wb_push(text,text,text) to anon,authenticated;
notify pgrst,'reload schema';