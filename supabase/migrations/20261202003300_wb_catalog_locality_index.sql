create function public.edpvz_wb_address_localities(p_address text)
returns text[] language sql immutable strict set search_path = ''
as $$
  select array(
    select btrim(regexp_replace(btrim(split_part(part, '(', 1)),
      '^(г(ород|\.)|с(ело|\.)|пос(ёлок|елок|\.)|п\.|деревня|д\.|пгт\.?)\s*', ''))
    from unnest(string_to_array(lower(p_address), ',')) as part
  )
$$;
revoke all on function public.edpvz_wb_address_localities(text) from public;
grant execute on function public.edpvz_wb_address_localities(text) to edpvz_wb_directory_worker;
create index edpvz_wb_directory_localities on public.edpvz_wb_directory
  using gin (public.edpvz_wb_address_localities(address)) where missing_since is null;
