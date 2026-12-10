-- Deals (PLAN.md step 7): happy hours and discounts on a place, with their own weekly hours in
-- opening_hours syntax. Never a pin: the place's card and list row show them. Anyone who may
-- change a place may add one; every add and removal goes to place_log like other place edits,
-- and moderators can take one down.
create table place_deals (
  id bigint generated always as identity primary key,
  place_id text not null references places (osm_id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  hours text not null check (char_length(hours) between 1 and 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index place_deals_place_idx on place_deals (place_id) where removed_at is null;
create index place_deals_user_idx on place_deals (created_by) where created_by is not null;
alter table place_deals enable row level security;

-- Adds a deal; HQ015 when the place already has `p_max` deals, P0002 for an unknown place.
create function deal_add(p_user uuid, p_place text, p_label text, p_hours text, p_max integer)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  if not exists (select 1 from places where osm_id = p_place) then
    raise exception 'unknown place' using errcode = 'P0002';
  end if;
  if (select count(*) from place_deals where place_id = p_place and removed_at is null) >= p_max then
    raise exception 'too many deals' using errcode = 'HQ015';
  end if;
  insert into place_deals (place_id, label, hours, created_by)
  values (p_place, btrim(p_label), btrim(p_hours), p_user) returning id into v_id;
  insert into place_log (place_id, user_id, action, value)
  values (p_place, p_user, 'deal', btrim(p_label) || ' · ' || btrim(p_hours));
  return v_id;
end $$;

-- Takes a deal down: its adder, or a moderator (`p_moderator`). False when it is not theirs or
-- already gone.
create function deal_remove(p_user uuid, p_id bigint, p_moderator boolean default false)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  d place_deals;
begin
  update place_deals set removed_at = now()
  where id = p_id and removed_at is null and (p_moderator or created_by = p_user)
  returning * into d;
  if not found then return false; end if;
  insert into place_log (place_id, user_id, action, value)
  values (d.place_id, p_user, 'deal_removed', d.label);
  return true;
end $$;

-- The live deals of open, listed places around a grid point (the same grid as places_area).
create function deals_area(lat double precision, lng double precision, radius_m double precision,
  max_deals integer default 2000)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(x.j order by x.id), '[]'::jsonb) from (
    select d.id, jsonb_build_object('id', d.id, 'placeId', d.place_id, 'label', d.label,
      'hours', d.hours) as j
    from place_deals d
    join places p on p.osm_id = d.place_id
    left join place_changes c on c.place_id = p.osm_id
    where d.removed_at is null and not coalesce(c.closed, false)
      and st_dwithin(p.point, st_point(lng, lat)::geography, least(radius_m, 60000))
    order by d.id
    limit max_deals
  ) x
$$;

-- The moderators' look at deals added in the last `p_days`, newest first.
create function deals_recent(p_days integer default 7, p_limit integer default 200)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
    select d.created_at as at, jsonb_build_object('id', d.id, 'placeId', d.place_id,
      'placeName', p.name, 'label', d.label, 'hours', d.hours, 'at', d.created_at) as j
    from place_deals d join places p on p.osm_id = d.place_id
    where d.removed_at is null and d.created_at > now() - make_interval(days => p_days)
    order by d.created_at desc
    limit p_limit
  ) x
$$;

-- The export also lists the deals the account added.
alter function account_export(uuid) rename to account_export_m42;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select account_export_m42(p_user) || jsonb_build_object(
    'deals', coalesce((select jsonb_agg(jsonb_build_object('placeId', d.place_id,
      'label', d.label, 'hours', d.hours, 'createdAt', d.created_at,
      'removedAt', d.removed_at) order by d.created_at)
      from place_deals d where d.created_by = p_user), '[]'::jsonb));
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'deal_add(uuid, text, text, text, integer)', 'deal_remove(uuid, bigint, boolean)',
    'deals_area(double precision, double precision, double precision, integer)',
    'deals_recent(integer, integer)', 'account_export(uuid)', 'account_export_m42(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
