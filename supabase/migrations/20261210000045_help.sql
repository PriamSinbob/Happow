-- The help button (PLAN.md step 12): a person chooses up to `help.maxPeople` app users in
-- advance, from contacts who have them too. Pressing it (after the offer to call the emergency
-- number) alerts only them: a web push and a blinking dot on their maps. The location is
-- updated while the alert is on and deleted when it ends: on "I'm safe", or after
-- `help.endAfterMinutes`. No one else sees it.

create table help_people (
  owner uuid not null references auth.users (id) on delete cascade,
  helper uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner, helper),
  check (owner <> helper)
);
create index help_people_helper_idx on help_people (helper);
alter table help_people enable row level security;

-- One alert per person while it is on; the row (and the location in it) is deleted at the end.
create table help_alerts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  point extensions.geography(point, 4326),
  located_at timestamptz
);
alter table help_alerts enable row level security;

-- Contacts both ways and not blocked: only they can be on someone's help list.
create function help_mutual(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from contacts where owner = p_a and contact = p_b and not blocked)
    and exists (select 1 from contacts where owner = p_b and contact = p_a and not blocked);
$$;

-- The help list, replaced whole: people who are not mutual contacts are left out.
create function help_people_set(p_user uuid, p_helpers uuid[], p_max integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if cardinality(p_helpers) > p_max then
    raise exception 'too many people' using errcode = 'HQ019';
  end if;
  delete from help_people where owner = p_user;
  insert into help_people (owner, helper)
    select distinct p_user, h from unnest(p_helpers) h
    where h <> p_user and help_mutual(p_user, h);
  return help_people_get(p_user);
end;
$$;

-- The help list with names, for the settings screen. A person who stopped being a mutual
-- contact drops out of it.
create function help_people_get(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.helper, 'name', p.display_name)
    order by h.created_at), '[]'::jsonb)
  from help_people h
  left join profiles p on p.user_id = h.helper
  where h.owner = p_user and help_mutual(p_user, h.helper);
$$;

-- Starts (or restarts) the alert with the location when known, and gives back the helpers'
-- push subscriptions and the person's name for the message. Ended alerts are deleted first.
create function help_start(p_user uuid, p_lat double precision, p_lng double precision,
  p_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ends timestamptz := now() + make_interval(mins => p_minutes);
begin
  delete from help_alerts where ends_at <= now();
  if not exists (select 1 from help_people h where h.owner = p_user
      and help_mutual(p_user, h.helper)) then
    raise exception 'no helpers' using errcode = 'HQ020';
  end if;
  insert into help_alerts (user_id, ends_at, point, located_at)
    values (p_user, v_ends,
      case when p_lat is null then null else st_point(p_lng, p_lat)::geography end,
      case when p_lat is null then null else now() end)
  on conflict (user_id) do update
    set started_at = now(), ends_at = excluded.ends_at, point = excluded.point,
      located_at = excluded.located_at;
  return jsonb_build_object(
    'endsAt', v_ends,
    'name', (select display_name from profiles where user_id = p_user),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint,
        'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang))
      from push_subscriptions s
      join help_people h on h.helper = s.user_id
      where h.owner = p_user and help_mutual(p_user, h.helper)), '[]'::jsonb));
end;
$$;

-- A new location while the alert is on; false once it has ended.
create function help_locate(p_user uuid, p_lat double precision, p_lng double precision)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  with u as (
    update help_alerts set point = st_point(p_lng, p_lat)::geography, located_at = now()
    where user_id = p_user and ends_at > now()
    returning 1
  )
  select exists (select 1 from u);
$$;

-- "I'm safe": the alert and its location are deleted.
create function help_end(p_user uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  with d as (delete from help_alerts where user_id = p_user returning 1)
  select exists (select 1 from d);
$$;

-- The alerts on now of people who have p_user on their help list: the blinking dots.
create function help_watch(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  delete from help_alerts where ends_at <= now();
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id,
      'name', p.display_name, 'startedAt', a.started_at, 'endsAt', a.ends_at,
      'lat', st_y(a.point::geometry), 'lng', st_x(a.point::geometry),
      'locatedAt', a.located_at) order by a.started_at)
    from help_alerts a
    join help_people h on h.owner = a.user_id and h.helper = p_user
    left join profiles p on p.user_id = a.user_id
    where a.ends_at > now() and help_mutual(a.user_id, p_user)), '[]'::jsonb);
end;
$$;

-- The export lists the help list; an alert is deleted when it ends, so only one on now shows.
alter function account_export(uuid) rename to account_export_m45;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public, extensions
as $$
  select account_export_m45(p_user) || jsonb_build_object(
    'help', jsonb_build_object(
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', h.helper,
        'since', h.created_at) order by h.created_at)
        from help_people h where h.owner = p_user), '[]'::jsonb),
      'helping', coalesce((select jsonb_agg(h.owner) from help_people h
        where h.helper = p_user), '[]'::jsonb),
      'alert', (select jsonb_build_object('startedAt', a.started_at, 'endsAt', a.ends_at,
        'lat', st_y(a.point::geometry), 'lng', st_x(a.point::geometry))
        from help_alerts a where a.user_id = p_user)));
$$;

-- The cron job: alerts that ran out, with their location, are deleted even when nobody looks.
create function help_purge() returns integer
language sql security definer
set search_path = public, extensions
as $$
  with d as (delete from help_alerts where ends_at <= now() returning 1)
  select count(*)::integer from d;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'help_mutual(uuid, uuid)', 'help_people_set(uuid, uuid[], integer)',
    'help_people_get(uuid)',
    'help_start(uuid, double precision, double precision, integer)',
    'help_locate(uuid, double precision, double precision)', 'help_end(uuid)',
    'help_watch(uuid)', 'help_purge()', 'account_export(uuid)', 'account_export_m45(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
