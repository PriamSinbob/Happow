-- Chains (PLAN.md step 10): an organiser, or the adder of the events, links events and places
-- into one evening route. A stop counts as visited on the person's own "I'm here" tap, kept on
-- their device: no stamps or perks yet, so nothing about visits is stored here.

create table chains (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 60),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index chains_created_by_idx on chains (created_by) where removed_at is null;
alter table chains enable row level security;

-- One stop: an event or a place, in order.
create table chain_stops (
  chain_id bigint not null references chains (id) on delete cascade,
  position smallint not null,
  event_id text references events (id) on delete cascade,
  place_id text references places (osm_id) on delete cascade,
  primary key (chain_id, position),
  check ((event_id is null) <> (place_id is null))
);
create index chain_stops_event_idx on chain_stops (event_id) where event_id is not null;
create index chain_stops_place_idx on chain_stops (place_id) where place_id is not null;
alter table chain_stops enable row level security;

-- Creates a chain (p_id null) or replaces its name and stops: [{eventId} | {placeId}] in order.
-- An event stop must be the account's to host: its organiser, or its adder (an approved
-- submission); a moderator's hidden event never. Any place may be a stop. Reads show only public
-- events.
create function chain_save(p_user uuid, p_id bigint, p_name text, p_stops jsonb,
  p_max_stops integer, p_max_chains integer)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
  s jsonb;
  i integer := 0;
  v_event text;
  v_place text;
begin
  if jsonb_array_length(p_stops) > p_max_stops then
    raise exception 'too many stops' using errcode = 'HQ016';
  end if;
  if p_id is null then
    if (select count(*) from chains where created_by = p_user and removed_at is null)
        >= p_max_chains then
      raise exception 'too many chains' using errcode = 'HQ017';
    end if;
    insert into chains (name, created_by) values (p_name, p_user) returning id into v_id;
  else
    update chains set name = p_name
      where id = p_id and created_by = p_user and removed_at is null
      returning id into v_id;
    if v_id is null then
      raise exception 'unknown chain' using errcode = 'P0002';
    end if;
    delete from chain_stops where chain_id = v_id;
  end if;
  for s in select value from jsonb_array_elements(p_stops) loop
    v_event := s ->> 'eventId';
    v_place := s ->> 'placeId';
    if v_event is not null then
      if not exists (select 1 from events where id = v_event and not hidden) then
        raise exception 'unknown event' using errcode = 'P0002';
      end if;
      if coalesce(event_role(p_user, v_event), '') not in ('organiser', 'contributor') then
        raise exception 'not your event' using errcode = '42501';
      end if;
      v_place := null;
    elsif v_place is not null then
      if not exists (select 1 from places where osm_id = v_place) then
        raise exception 'unknown place' using errcode = 'P0002';
      end if;
    else
      raise exception 'empty stop' using errcode = '22023';
    end if;
    insert into chain_stops (chain_id, position, event_id, place_id)
      values (v_id, i, v_event, v_place);
    i := i + 1;
  end loop;
  return v_id;
end;
$$;

-- Its creator takes a chain down.
create function chain_remove(p_user uuid, p_id bigint)
returns boolean
language sql
security definer
set search_path = public
as $$
  with d as (
    update chains set removed_at = now()
    where id = p_id and created_by = p_user and removed_at is null
    returning 1
  )
  select exists (select 1 from d);
$$;

-- One chain with its stops in order: events (public only) with their times, places with their
-- hours (a correction counts while OSM still says what it replaced). Null when there is none.
create function chain_get(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'stops', coalesce((
    select jsonb_agg(x.j order by x.position) from (
      select s.position, case when s.event_id is not null then jsonb_build_object(
          'type', 'event', 'id', e.id, 'title', e.title, 'startAt', e.start_at,
          'endAt', e.end_at, 'venue', v.name, 'cancelled', e.status = 'cancelled',
          'lat', st_y(e.point::geometry), 'lng', st_x(e.point::geometry))
        else jsonb_build_object(
          'type', 'place', 'id', p.osm_id, 'title', p.name, 'kind', p.kind,
          'openingHours', case when pc.hours is not null
            and pc.hours_base is not distinct from p.opening_hours then pc.hours
            else p.opening_hours end,
          'lat', st_y(p.point::geometry), 'lng', st_x(p.point::geometry))
        end as j
      from chain_stops s
      left join events e on e.id = s.event_id and e.visibility = 'public' and not e.hidden
      left join venues v on v.id = e.venue_id
      left join places p on p.osm_id = s.place_id
      left join place_changes pc on pc.place_id = p.osm_id
      where s.chain_id = c.id and (e.id is not null or (p.osm_id is not null
        and not coalesce(pc.closed, false)))
    ) x), '[]'::jsonb))
  from chains c
  where c.id = p_id and c.removed_at is null;
$$;

-- The chains an event is a stop of: the chip on its card.
create function chains_for(p_event text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
    'stops', (select count(*) from chain_stops x where x.chain_id = c.id)) order by c.id),
    '[]'::jsonb)
  from chains c
  where c.removed_at is null
    and exists (select 1 from chain_stops s join events e on e.id = s.event_id
      where s.chain_id = c.id and s.event_id = p_event and e.visibility = 'public'
        and not e.hidden);
$$;

-- The account's own chains, for the hosting face.
create function my_chains(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
    'stops', (select count(*) from chain_stops x where x.chain_id = c.id))
    order by c.created_at desc), '[]'::jsonb)
  from chains c
  where c.created_by = p_user and c.removed_at is null;
$$;

-- The export also lists the account's chains.
alter function account_export(uuid) rename to account_export_m43;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select account_export_m43(p_user) || jsonb_build_object(
    'chains', coalesce((select jsonb_agg(jsonb_build_object('name', c.name,
      'createdAt', c.created_at, 'removedAt', c.removed_at,
      'stops', coalesce((select jsonb_agg(jsonb_build_object('eventId', s.event_id,
        'placeId', s.place_id) order by s.position)
        from chain_stops s where s.chain_id = c.id), '[]'::jsonb))
      order by c.created_at)
      from chains c where c.created_by = p_user), '[]'::jsonb));
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'chain_save(uuid, bigint, text, jsonb, integer, integer)', 'chain_remove(uuid, bigint)',
    'chain_get(bigint)', 'chains_for(text)', 'my_chains(uuid)', 'account_export(uuid)',
    'account_export_m43(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
