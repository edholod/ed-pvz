create table public.edpvz_recovery_addresses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  confirmed_at timestamptz not null default now()
);

create table public.edpvz_recovery_tokens (
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('confirm', 'reset')),
  email text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  primary key (user_id, purpose)
);

create table public.edpvz_recovery_limits (
  bucket text primary key,
  started_at timestamptz not null,
  hits integer not null
);

alter table public.edpvz_recovery_addresses enable row level security;
alter table public.edpvz_recovery_tokens enable row level security;
alter table public.edpvz_recovery_limits enable row level security;
revoke all on public.edpvz_recovery_addresses, public.edpvz_recovery_tokens, public.edpvz_recovery_limits from public, anon, authenticated;
grant select on public.edpvz_recovery_addresses to service_role;
grant insert, update, select on public.edpvz_recovery_tokens to service_role;

create function public.edpvz_recovery_allow(bucket_key text, max_hits integer, seconds integer)
returns boolean language sql set search_path = '' as $$
  insert into public.edpvz_recovery_limits as limits (bucket, started_at, hits)
  values (bucket_key, now(), 1)
  on conflict (bucket) do update
    set started_at = case when limits.started_at <= now() - make_interval(secs => seconds)
                          then now() else limits.started_at end,
        hits = case when limits.started_at <= now() - make_interval(secs => seconds)
                    then 1 else least(limits.hits + 1, max_hits + 1) end
  returning hits <= max_hits;
$$;
grant select, insert, update on public.edpvz_recovery_limits to service_role;

create function public.edpvz_recovery_redeem(digest text, token_purpose text, actor uuid default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  consumed public.edpvz_recovery_tokens;
  target_user uuid;
begin
  select user_id into target_user from public.edpvz_recovery_tokens
    where token_hash = digest and purpose = token_purpose and expires_at > now()
      and (purpose = 'reset' or user_id = actor);
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('edpvz-recovery:' || target_user::text, 0));
  delete from public.edpvz_recovery_tokens
    where token_hash = digest and purpose = token_purpose and expires_at > now()
      and (purpose = 'reset' or user_id = actor)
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
grant insert, update on public.edpvz_recovery_addresses to service_role;
grant delete on public.edpvz_recovery_tokens to service_role;
revoke all on function public.edpvz_recovery_allow(text,integer,integer), public.edpvz_recovery_redeem(text,text,uuid) from public, anon, authenticated;
grant execute on function public.edpvz_recovery_allow(text,integer,integer), public.edpvz_recovery_redeem(text,text,uuid) to service_role;
