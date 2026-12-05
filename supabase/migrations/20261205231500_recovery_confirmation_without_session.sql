create or replace function public.edpvz_recovery_redeem(digest text, token_purpose text, actor uuid default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  consumed public.edpvz_recovery_tokens;
  target_user uuid;
begin
  select user_id into target_user from public.edpvz_recovery_tokens
    where token_hash = digest and purpose = token_purpose and expires_at > now()
      and (actor is null or purpose = 'reset' or user_id = actor);
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('edpvz-recovery:' || target_user::text, 0));
  delete from public.edpvz_recovery_tokens
    where token_hash = digest and purpose = token_purpose and expires_at > now()
      and (actor is null or purpose = 'reset' or user_id = actor)
    returning * into consumed;
  if not found then return null; end if;
  if consumed.purpose = 'confirm' then
    insert into public.edpvz_recovery_addresses (user_id, email)
      values (consumed.user_id, consumed.email)
      on conflict (user_id) do update set email = excluded.email, confirmed_at = now();
    delete from public.edpvz_recovery_tokens where user_id = consumed.user_id and purpose = 'reset';
  elsif not exists (
    select 1 from public.edpvz_recovery_addresses
      where user_id = consumed.user_id and email = consumed.email
  ) then return null;
  end if;
  return consumed.user_id;
end;
$$;
