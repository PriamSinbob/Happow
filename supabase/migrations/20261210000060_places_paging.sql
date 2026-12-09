-- Places reads in pages. PostgREST answers at most 1,000 rows a request (Supabase's max-rows),
-- below places.maxPerArea, so /api/places asks again with `skip` rows in until a short page.
-- The order gets a tie-breaker (the id), so pages neither repeat nor miss a place.
-- Calls without `skip` read as before.

drop function places_area(double precision, double precision, double precision, integer, integer);
create function places_area(
  lat double precision,
  lng double precision,
  radius_m double precision,
  max_places integer default 3000,
  report_days integer default 30,
  skip integer default 0
)
returns table (
  id text, name text, kind text, lat double precision, lng double precision, address text,
  website text, opening_hours text, private_until timestamptz, closed_reports integer
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with here as (
    select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography as g
  ), shown as (
    select p.*,
      coalesce(
        case when c.hours_base is not distinct from p.opening_hours then c.hours end,
        p.opening_hours
      ) as hours,
      case when c.private_until > now() then c.private_until end as party
    from places p
    left join place_changes c on c.place_id = p.osm_id
    where not coalesce(c.closed, false)
  )
  select
    s.osm_id, s.name, s.kind,
    extensions.st_y(s.point::extensions.geometry), extensions.st_x(s.point::extensions.geometry),
    s.address, s.website, s.hours, s.party,
    (select count(*)::int from place_closed_reports r
      where r.place_id = s.osm_id and r.at > now() - make_interval(days => report_days))
  from shown s
  cross join here
  where extensions.st_dwithin(s.point, here.g, least(radius_m, 60000))
    and s.hours is not null
  order by extensions.st_distance(s.point, here.g), s.osm_id
  limit least(greatest(max_places, 1), 10000)
  offset greatest(skip, 0);
$$;
revoke all on function places_area(double precision, double precision, double precision, integer,
  integer, integer) from public;
grant execute on function places_area(double precision, double precision, double precision,
  integer, integer, integer) to service_role;

drop function places_unknown(double precision, double precision, double precision, integer);
create function places_unknown(
  lat double precision,
  lng double precision,
  radius_m double precision,
  max_places integer default 3000,
  skip integer default 0
)
returns table (
  id text, name text, kind text, lat double precision, lng double precision, address text,
  website text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with here as (
    select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography as g
  ), shown as (
    select p.*,
      coalesce(
        case when c.hours_base is not distinct from p.opening_hours then c.hours end,
        p.opening_hours
      ) as hours
    from places p
    left join place_changes c on c.place_id = p.osm_id
    where not coalesce(c.closed, false)
  )
  select
    s.osm_id, s.name, s.kind,
    extensions.st_y(s.point::extensions.geometry), extensions.st_x(s.point::extensions.geometry),
    s.address, s.website
  from shown s
  cross join here
  where extensions.st_dwithin(s.point, here.g, least(radius_m, 60000))
    and s.hours is null
  order by extensions.st_distance(s.point, here.g), s.osm_id
  limit least(greatest(max_places, 1), 10000)
  offset greatest(skip, 0);
$$;
revoke all on function places_unknown(double precision, double precision, double precision, integer,
  integer) from public;
grant execute on function places_unknown(double precision, double precision, double precision,
  integer, integer) to service_role;
