-- Plan 102 · search_places can keep to a trip's countries, so a small town there isn't crowded
-- out by bigger places of the same name elsewhere.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into public.places (id, kind, name, country_code, country_name, time_zone, currency, population, aliases, source, search) values
  ('gn:1850147', 'city', 'Tokyo', 'JP', 'Japan', 'Asia/Tokyo', 'JPY', 8336599, '{}', 'geonames', 'tokyo'),
  ('gn:t1', 'city', 'Tokat', 'TR', 'Türkiye', 'Europe/Istanbul', 'TRY', 155000, '{}', 'geonames', 'tokat'),
  ('gn:1277333', 'city', 'Bengaluru', 'IN', 'India', 'Asia/Kolkata', 'INR', 8443675, '{Bangalore}', 'geonames', 'bengaluru | bangalore');

set local role anon;

select is(
  (select array_agg(id order by id) from public.search_places('tok', 8, array['TR'])),
  array['gn:t1'],
  'with countries, only places in them'
);
select is(
  (select count(*) from public.search_places('tok', 8, array['IN']))::int,
  0,
  'nothing in those countries finds nothing'
);
select is(
  (select array_agg(id order by id) from public.search_places('tok', 8, array['JP', 'TR'])),
  array['gn:1850147', 'gn:t1'],
  'several countries'
);
select is(
  (select count(*) from public.search_places('tok', 8))::int,
  2,
  'without countries, everywhere, as before'
);
select is(
  (select count(*) from public.search_places('tok', 8, array[]::text[]))::int,
  2,
  'an empty list means everywhere'
);

select * from finish();
rollback;
