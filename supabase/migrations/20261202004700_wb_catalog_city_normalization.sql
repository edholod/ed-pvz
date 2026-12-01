create or replace function public.edpvz_wb_city_from_address(p_address text)
returns text language sql immutable strict set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    regexp_replace(btrim(split_part(part, '(', 1)),
      '^(город|г[.]?|село|с[.]?|деревня|д[.]?|рабочий пос[её]лок|городской пос[её]лок|пос[её]лок|пос[.]?|п[.]?|пгт[.]?|рп[.]?|станица|ст-ца|хутор|х[.]?|аул|кишлак|агрогородок|аг[.]?)[[:space:]]+', '', 'i'),
    '[[:space:]]+(ул[.]?|улица|проспект|переулок|бульвар|шоссе|набережная)[[:space:]]+.*$', '', 'i')), '')
  from unnest(string_to_array(regexp_replace(p_address, '^\s*[0-9]{5,6}\s+', ''), ',')) with ordinality as segments(part, n)
  where char_length(btrim(part)) between 2 and 100
    and btrim(part) !~* '^(россия|рф|беларусь|казахстан|узбекистан|армения|киргизия|кыргызстан|грузия|азербайджан|израиль|таджикистан|эфиопия|танзания)$'
    and btrim(part) !~* '(^(м[.]о[.]?|г[.]о[.]?|муниципальный округ|городской округ)[[:space:]]|^респ[.]?[[:space:]]|^республика[[:space:]]|^регион[[:space:]]|[[:space:]](область|обл[.]?|край|район|р-н|округ|district|region)$|^(ул[.]?|улица|проспект|пер[.]?|переулок|шоссе|набережная|бульвар)[[:space:]])'
    and (strpos(part, ')') = 0 or strpos(part, '(') > 0)
    and btrim(part) ~ '[[:alpha:]]'
    and btrim(part) !~ '^[[:digit:]]{5,6}[[:space:]]'
  order by n limit 1
$$;
revoke all on function public.edpvz_wb_city_from_address(text) from public;


refresh materialized view concurrently public.edpvz_wb_catalog_localities;
refresh materialized view concurrently public.edpvz_wb_catalog_city_options;
