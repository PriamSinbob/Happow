-- Last seats (PLAN.md step 11): the organiser of a claimed event releases seats for tonight with
-- a door price. The row and the pin badge show only while seats are left and the event is on.

create table last_seats (
  event_id text primary key references events (id) on delete cascade,
  seats integer not null check (seats between 0 and 10000),
  door_price numeric(10, 2) check (door_price >= 0),
  currency text check (char_length(currency) = 3),
  set_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table last_seats enable row level security;

-- Sets (or, with 0, ends) the seats left: only the event's claimed organiser, and only for an
-- event that has not ended and starts within `p_ahead_hours` ("tonight").
create function seats_set(p_user uuid, p_event text, p_seats integer, p_price numeric,
  p_currency text, p_ahead_hours integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from events where id = p_event and visibility = 'public'
      and not hidden and status <> 'cancelled') then
    raise exception 'unknown event' using errcode = 'P0002';
  end if;
  if event_role(p_user, p_event) is distinct from 'organiser' then
    raise exception 'not the organiser' using errcode = '42501';
  end if;
  if not exists (select 1 from events where id = p_event and end_at > now()
      and start_at < now() + make_interval(hours => p_ahead_hours)) then
    raise exception 'not tonight' using errcode = 'HQ018';
  end if;
  insert into last_seats (event_id, seats, door_price, currency, set_by)
    values (p_event, p_seats, p_price, p_currency, p_user)
  on conflict (event_id) do update
    set seats = excluded.seats, door_price = excluded.door_price,
      currency = excluded.currency, set_by = excluded.set_by, updated_at = now();
  return true;
end;
$$;

-- The events within radius_m that have seats left now: [{eventId, seats, doorPrice, currency}].
-- Seats count for the night they were set: older than `p_ahead_hours` they no longer show (a
-- festival's seats are set again each day).
create function seats_area(lat double precision, lng double precision, radius_m double precision,
  p_ahead_hours integer default 12)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object('eventId', s.event_id, 'seats', s.seats,
    'doorPrice', s.door_price, 'currency', s.currency) order by s.event_id), '[]'::jsonb)
  from last_seats s
  join events e on e.id = s.event_id
  where s.seats > 0 and e.end_at > now() and e.status <> 'cancelled'
    and e.visibility = 'public' and not e.hidden
    and s.updated_at > now() - make_interval(hours => p_ahead_hours)
    and st_dwithin(e.point, st_point(lng, lat)::geography, least(radius_m, 60000));
$$;

-- The export also lists the seats the account released.
alter function account_export(uuid) rename to account_export_m44;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select account_export_m44(p_user) || jsonb_build_object(
    'seats', coalesce((select jsonb_agg(jsonb_build_object('eventId', s.event_id,
      'seats', s.seats, 'doorPrice', s.door_price, 'currency', s.currency,
      'updatedAt', s.updated_at) order by s.updated_at)
      from last_seats s where s.set_by = p_user), '[]'::jsonb));
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'seats_set(uuid, text, integer, numeric, text, integer)',
    'seats_area(double precision, double precision, double precision, integer)',
    'account_export(uuid)', 'account_export_m44(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
