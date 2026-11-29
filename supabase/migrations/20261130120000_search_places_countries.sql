-- Plan 102 · search_places can keep to a list of countries (ISO alpha-2), so the stops of a
-- trip are searched only in the trip's countries and a small town there isn't crowded out by
-- bigger places of the same name elsewhere. Null or an empty list searches everywhere, as before.
-- The old two-argument version is replaced: callers that pass only q and lim reach this one.
drop function if exists public.search_places(text, integer);

create function public.search_places(q text, lim integer default 8, countries text[] default null)
returns setof public.places
language sql
stable
set search_path = ''
as $$
  select p.*
  from public.places p
  where char_length(q) between 2 and 60
    and (p.search like q || '%' or p.search like '% ' || q || '%')
    and (countries is null or cardinality(countries) = 0 or p.country_code = any (countries))
  order by (p.search like q || '%') desc, p.population + p.boost * 100000 desc
  limit least(greatest(lim, 1), 20);
$$;

grant execute on function public.search_places(text, integer, text[]) to anon, authenticated, service_role;
