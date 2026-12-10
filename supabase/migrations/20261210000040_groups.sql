-- Groups for classes and dorms (PLAN.md step 3).
--   * A group holds email addresses of people not on Happow yet, beside its members (accounts).
--   * Tags: free text, a few per group.
--   * A join link (/g/<token>): someone who opens it and agrees becomes a member (and a contact
--     of the group's owner); a new link retires the old one.
--   * Private events shared with a whole group (event_groups): people who join later are
--     invited too, and members see the group's events in one list.

alter table contact_groups
  add column tags text[] not null default '{}' check (cardinality(tags) <= 10),
  add column join_token text unique
    check (join_token is null or char_length(join_token) between 16 and 64);

create table contact_group_emails (
  group_id bigint not null references contact_groups (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254 and position('@' in email) > 1),
  added_at timestamptz not null default now(),
  primary key (group_id, email)
);
alter table contact_group_emails enable row level security;
create policy "own rows" on contact_group_emails for select to authenticated
  using (exists (select 1 from contact_groups g where g.id = group_id and g.owner = auth.uid()));

create table event_groups (
  event_id text not null references events (id) on delete cascade,
  group_id bigint not null references contact_groups (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, group_id)
);
create index event_groups_group_idx on event_groups (group_id);
alter table event_groups enable row level security;

-- Groups: create, rename, tag, delete; set the members (your unblocked contacts only) and the
-- email addresses. Members and addresses together stay within p_max_members.
drop function group_save(uuid, bigint, text, uuid[], integer);
create function group_save(
  p_user uuid,
  p_id bigint,
  p_name text,
  p_members uuid[],
  p_max integer,
  p_tags text[] default null,
  p_emails text[] default null,
  p_max_members integer default 2000
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  gid bigint := p_id;
begin
  if gid is null then
    if (select count(*) from contact_groups where owner = p_user) >= p_max then
      raise exception 'too many groups' using errcode = 'HQ012';
    end if;
    insert into contact_groups (owner, name) values (p_user, btrim(p_name)) returning id into gid;
  else
    update contact_groups set name = coalesce(btrim(p_name), name)
    where id = gid and owner = p_user;
    if not found then raise exception 'unknown group' using errcode = 'P0002'; end if;
  end if;
  if p_tags is not null then
    update contact_groups set tags = (
      select coalesce(array_agg(distinct t order by t), '{}') from (
        select left(btrim(x), 30) as t from unnest(p_tags) x where btrim(x) <> '' limit 10
      ) s)
    where id = gid;
  end if;
  if p_members is not null then
    delete from contact_group_members where group_id = gid;
    insert into contact_group_members (group_id, contact)
    select gid, c.contact from contacts c
    where c.owner = p_user and not c.blocked and c.contact = any (p_members);
  end if;
  if p_emails is not null then
    delete from contact_group_emails where group_id = gid;
    insert into contact_group_emails (group_id, email)
    select distinct gid, lower(btrim(e)) from unnest(p_emails) e
    where position('@' in btrim(e)) > 1 and char_length(btrim(e)) between 3 and 254
    on conflict do nothing;
  end if;
  if (select count(*) from contact_group_members where group_id = gid)
    + (select count(*) from contact_group_emails where group_id = gid) > p_max_members then
    raise exception 'too many members' using errcode = 'HQ014';
  end if;
  return gid;
end $$;

-- The contact book: contacts, your groups (with tags, addresses, join link and how many upcoming
-- events were shared with each) and your contact link.
create or replace function contacts_list(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.contact, 'name', p.display_name,
          'blocked', c.blocked, 'mutual', contact_mutual(p_user, c.contact),
          'since', c.created_at,
          'groups', coalesce((select jsonb_agg(m.group_id order by m.group_id)
            from contact_group_members m join contact_groups g on g.id = m.group_id
            where g.owner = p_user and m.contact = c.contact), '[]'::jsonb))
        order by c.blocked, lower(coalesce(p.display_name, '')))
      from contacts c left join profiles p on p.user_id = c.contact
      where c.owner = p_user), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name,
          'members', (select count(*) from contact_group_members m where m.group_id = g.id),
          'tags', to_jsonb(g.tags),
          'emails', coalesce((select jsonb_agg(x.email order by x.email)
            from contact_group_emails x where x.group_id = g.id), '[]'::jsonb),
          'link', g.join_token,
          'events', (select count(*) from event_groups eg join events e on e.id = eg.event_id
            where eg.group_id = g.id and e.end_at > now()))
        order by lower(g.name))
      from contact_groups g where g.owner = p_user), '[]'::jsonb),
    'link', (select token from contact_links where owner = p_user and retired_at is null))
$$;

-- A new join link for a group you own; the old one stops working.
create function group_link_new(p_user uuid, p_id bigint, p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  update contact_groups set join_token = p_token where id = p_id and owner = p_user;
  if not found then raise exception 'unknown group' using errcode = 'P0002'; end if;
  return p_token;
end $$;

-- Opening a join link: the group's name, tags, owner and size; null for an unknown link.
create function group_link_info(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', g.id, 'name', g.name, 'tags', to_jsonb(g.tags),
    'ownerName', p.display_name,
    'members', (select count(*) from contact_group_members m where m.group_id = g.id))
  from contact_groups g left join profiles p on p.user_id = g.owner
  where g.join_token = p_token
$$;

-- Joining through the link, having agreed: the person becomes the owner's contact and a member,
-- their address leaves the group's list, and they are invited to the group's upcoming events.
create function group_join(p_user uuid, p_token text, p_max_members integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g contact_groups;
  v_email text;
begin
  select * into g from contact_groups where join_token = p_token;
  if not found then raise exception 'unknown link' using errcode = 'P0002'; end if;
  if g.owner = p_user then raise exception 'own group' using errcode = 'HQ010'; end if;
  -- A waiting account's address is the one it signed in with, not its placeholder.
  v_email := coalesce(pending_email(p_user), (select lower(email) from auth.users where id = p_user));
  -- Someone listed by address takes their own place: the count does not grow.
  if not exists (select 1 from contact_group_members where group_id = g.id and contact = p_user)
    and not exists (select 1 from contact_group_emails where group_id = g.id and email = v_email)
    and (select count(*) from contact_group_members where group_id = g.id)
      + (select count(*) from contact_group_emails where group_id = g.id) >= p_max_members then
    raise exception 'too many members' using errcode = 'HQ014';
  end if;
  if not contact_connect(g.owner, p_user) then
    raise exception 'blocked' using errcode = 'HQ011';
  end if;
  insert into contact_group_members (group_id, contact) values (g.id, p_user)
  on conflict do nothing;
  if v_email is not null then
    delete from contact_group_emails where group_id = g.id and email = v_email;
  end if;
  insert into invitations (event_id, inviter, invitee)
  select eg.event_id, g.owner, p_user from event_groups eg
  join events e on e.id = eg.event_id
  where eg.group_id = g.id and e.end_at > now() and e.owner_id = g.owner
    and e.visibility = 'private'
  on conflict (event_id, invitee) where invitee is not null do nothing;
  return jsonb_build_object('id', g.id, 'name', g.name,
    'ownerName', (select display_name from profiles where user_id = g.owner));
end $$;

-- Leaving a group you are in (the owner removes people by editing the group).
create function group_leave(p_user uuid, p_id bigint)
returns boolean
language sql
security definer
set search_path = public
as $$
  with d as (delete from contact_group_members where group_id = p_id and contact = p_user
    returning 1)
  select exists (select 1 from d)
$$;

-- The groups you own and the groups you are in, each with its upcoming events that you can see
-- (yours, or those you are invited to), soonest first: one list of the group's parties.
create function groups_with_events(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select g.*, true as own from contact_groups g where g.owner = p_user
    union all
    select g.*, false from contact_groups g
    join contact_group_members m on m.group_id = g.id and m.contact = p_user
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'tags', to_jsonb(g.tags), 'own', g.own,
      'ownerName', (select display_name from profiles where user_id = g.owner),
      'members', (select count(*) from contact_group_members m where m.group_id = g.id),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title,
            'start_at', e.start_at, 'end_at', e.end_at, 'venue_name', v.name,
            'status', e.status,
            'answer', (select case when i.status = 'accepted' and i.maybe then 'maybe'
                else i.status end
              from invitations i where i.event_id = e.id and i.invitee = p_user
                and i.status <> 'revoked'))
          order by e.start_at)
        from event_groups eg join events e on e.id = eg.event_id
        left join venues v on v.id = e.venue_id
        where eg.group_id = g.id and e.end_at > now()
          and (e.owner_id = p_user or exists (select 1 from invitations i
            where i.event_id = e.id and i.invitee = p_user and i.status <> 'revoked'))),
        '[]'::jsonb))
    order by g.own desc, lower(g.name)), '[]'::jsonb)
  from mine g
$$;

-- Inviting a group also shares the event with it (event_groups), so later members are invited
-- as they join. The rest is unchanged: contacts and group members, blocks honoured.
create or replace function invite_people(p_user uuid, p_event text, p_people uuid[],
  p_groups bigint[], p_max integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if not exists (select 1 from events where id = p_event and owner_id = p_user
    and visibility = 'private') then
    raise exception 'not your event' using errcode = 'P0002';
  end if;
  insert into event_groups (event_id, group_id)
  select p_event, g.id from contact_groups g
  where g.owner = p_user and g.id = any (coalesce(p_groups, '{}'))
  on conflict do nothing;
  with wanted as (
    select unnest(coalesce(p_people, '{}')) as person
    union
    select m.contact from contact_group_members m join contact_groups g on g.id = m.group_id
    where g.owner = p_user and g.id = any (coalesce(p_groups, '{}'))
  ), ok as (
    select w.person from wanted w
    join contacts c on c.owner = p_user and c.contact = w.person and not c.blocked
    where not exists (select 1 from contacts b where b.owner = w.person and b.contact = p_user
      and b.blocked)
  ), added as (
    insert into invitations as i (event_id, inviter, invitee)
    select p_event, p_user, person from ok
    on conflict (event_id, invitee) where invitee is not null do update
      set status = 'pending', answered_at = null
      where i.status = 'revoked'
    returning 1
  )
  select count(*) into n from added;
  if (select count(*) from invitations where event_id = p_event and status <> 'revoked') > p_max then
    raise exception 'too many invitations' using errcode = 'HQ013';
  end if;
  return n;
end $$;

-- The addresses of your groups' email members, for the invitation email (once email can be
-- sent) or the count the inviter shares a link for.
-- With `p_event`, an address that already has a live link invitation to it (labelled with the
-- address) is left out, so inviting a group again emails only the addresses added since.
create function group_emails(p_user uuid, p_groups bigint[], p_event text default null)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct x.email), '{}')
  from contact_group_emails x join contact_groups g on g.id = x.group_id
  where g.owner = p_user and g.id = any (coalesce(p_groups, '{}'))
    and (p_event is null or not exists (
      select 1 from invitations i where i.event_id = p_event and i.inviter = p_user
        and i.token is not null and i.label = left(x.email, 40) and i.status <> 'revoked'))
$$;

-- Activating a waiting account keeps the groups it joined by link, and its address leaves the
-- lists of groups it is now in.
alter function pending_merge(uuid, uuid) rename to pending_merge_m40;
create function pending_merge(p_from uuid, p_to uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := pending_email(p_from);
begin
  if p_from <> p_to and v_email is not null then
    insert into contact_group_members (group_id, contact)
    select m.group_id, p_to from contact_group_members m
    join contact_groups g on g.id = m.group_id
    where m.contact = p_from and g.owner <> p_to
    on conflict do nothing;
    delete from contact_group_emails x where x.email = v_email and exists (
      select 1 from contact_group_members m where m.group_id = x.group_id and m.contact = p_to);
  end if;
  return pending_merge_m40(p_from, p_to);
end $$;

-- The export also covers the groups' tags, addresses and join links.
alter function account_export(uuid) rename to account_export_m40;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select account_export_m40(p_user) || jsonb_build_object(
    'groupDetails', (
      select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name,
        'tags', to_jsonb(g.tags), 'joinLink', g.join_token is not null,
        'emails', coalesce((select jsonb_agg(x.email order by x.email)
          from contact_group_emails x where x.group_id = g.id), '[]'::jsonb)) order by g.id),
        '[]'::jsonb)
      from contact_groups g where g.owner = p_user))
$$;

-- ---------- Grants ----------

do $$
declare
  f text;
begin
  foreach f in array array[
    'group_save(uuid, bigint, text, uuid[], integer, text[], text[], integer)',
    'contacts_list(uuid)', 'group_link_new(uuid, bigint, text)', 'group_link_info(text)',
    'group_join(uuid, text, integer)', 'group_leave(uuid, bigint)', 'groups_with_events(uuid)',
    'invite_people(uuid, text, uuid[], bigint[], integer)', 'group_emails(uuid, bigint[], text)',
    'pending_merge(uuid, uuid)', 'pending_merge_m40(uuid, uuid)',
    'account_export(uuid)', 'account_export_m40(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
