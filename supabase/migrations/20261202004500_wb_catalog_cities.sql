create function public.edpvz_wb_city_from_address(p_address text)
returns text language sql immutable strict set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    regexp_replace(btrim(split_part(part, '(', 1)),
      '^(город|г[.]?|село|с[.]?|деревня|д[.]?|рабочий пос[её]лок|городской пос[её]лок|пос[её]лок|пос[.]?|п[.]?|пгт[.]?|рп[.]?|станица|ст-ца|хутор|аул|кишлак)[[:space:]]+', '', 'i'),
    '[[:space:]]+(ул[.]?|улица|проспект|переулок|бульвар|шоссе|набережная)[[:space:]]+.*$', '', 'i')), '')
  from unnest(string_to_array(p_address, ',')) with ordinality as segments(part, n)
  where char_length(btrim(part)) between 2 and 100
    and btrim(part) !~* '^(россия|рф|беларусь|казахстан|узбекистан|армения|киргизия|кыргызстан|грузия|азербайджан|израиль|таджикистан|эфиопия|танзания)$'
    and btrim(part) !~* '(^респ[.]?[[:space:]]|^республика[[:space:]]|^регион[[:space:]]|[[:space:]](область|обл[.]?|край|район|р-н|округ|district|region)$|^(ул[.]?|улица|проспект|пер[.]?|переулок|шоссе|набережная|бульвар)[[:space:]])'
    and btrim(part) ~ '[[:alpha:]]'
    and btrim(part) !~ '^[[:digit:]]{5,6}[[:space:]]'
  order by n limit 1
$$;
revoke all on function public.edpvz_wb_city_from_address(text) from public;

create materialized view public.edpvz_wb_catalog_localities as
select q.wb_id, q.label, lower(q.label) as city
from (
  select wb_id, public.edpvz_wb_city_from_address(address) as label
  from public.edpvz_wb_directory where missing_since is null
) q
where q.label is not null;
create unique index edpvz_wb_catalog_localities_id on public.edpvz_wb_catalog_localities(wb_id);
create index edpvz_wb_catalog_localities_city on public.edpvz_wb_catalog_localities(city, wb_id);
revoke all on public.edpvz_wb_catalog_localities from public, anon, authenticated;

create materialized view public.edpvz_wb_catalog_city_options as
select city, min(label) as label from public.edpvz_wb_catalog_localities group by city;
create unique index edpvz_wb_catalog_city_options_city on public.edpvz_wb_catalog_city_options(city);
revoke all on public.edpvz_wb_catalog_city_options from public, anon, authenticated;

create function public.edpvz_wb_public_cities()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(c.label order by c.city),'[]'::jsonb) from public.edpvz_wb_catalog_city_options c
$$;
revoke all on function public.edpvz_wb_public_cities() from public;
grant execute on function public.edpvz_wb_public_cities() to anon, authenticated;

select cron.schedule('edpvz-wb-catalog-cities-daily','20 1 * * *',
  'refresh materialized view concurrently public.edpvz_wb_catalog_localities; refresh materialized view concurrently public.edpvz_wb_catalog_city_options;');
