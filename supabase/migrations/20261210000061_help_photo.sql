-- One photo for the help list (owner decision, Dec 11 2026): a selfie taken on the day, so the
-- people on someone's help list can recognise them by today's look and outfit. Not a profile
-- photo: nobody else ever sees it. It is shown to the help list only while that person's alert
-- is on and for `help.photo.afterEndHours` after it ends, and deleted `help.photo.keepHours`
-- after it was taken (never while it may still be shown). One per person: a new one replaces it.

create table help_photos (
  user_id uuid primary key references auth.users (id) on delete cascade,
  image bytea not null,
  media_type text not null check (media_type in ('image/jpeg', 'image/webp')),
  taken_at timestamptz not null default now(),
  -- The help list may see it until then: set when an alert starts and when it ends.
  shown_until timestamptz,
  keep_until timestamptz not null
);
alter table help_photos enable row level security;

-- Saves (or replaces) the photo; it is kept p_keep_hours, longer only while it may be shown.
create function help_photo_set(p_user uuid, p_image text, p_media text, p_keep_hours integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keep timestamptz := now() + make_interval(hours => p_keep_hours);
begin
  insert into help_photos (user_id, image, media_type, taken_at, keep_until)
    values (p_user, decode(p_image, 'base64'), p_media, now(), v_keep)
  on conflict (user_id) do update
    set image = excluded.image, media_type = excluded.media_type, taken_at = now(),
      keep_until = greatest(v_keep, coalesce(help_photos.shown_until, v_keep));
  return help_photo_get(p_user);
end;
$$;

-- Your own photo's times, for settings; null when there is none (or it has run out).
create function help_photo_get(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('takenAt', taken_at, 'keptUntil', keep_until)
  from help_photos where user_id = p_user and keep_until > now();
$$;

create function help_photo_delete(p_user uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  with d as (delete from help_photos where user_id = p_user returning 1)
  select exists (select 1 from d);
$$;

-- The help list may see the photo until p_until (an alert started, or ended); it is kept at
-- least that long.
create function help_photo_show(p_user uuid, p_until timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update help_photos set shown_until = p_until, keep_until = greatest(keep_until, p_until)
  where user_id = p_user;
$$;

-- The image for p_viewer: their own, or that of someone who has them on their help list while
-- it is shown. Null otherwise: the API answers 404 then, the same as when there is none.
create function help_photo_for(p_viewer uuid, p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('image', translate(encode(f.image, 'base64'), E'\n', ''),
    'mediaType', f.media_type, 'takenAt', f.taken_at)
  from help_photos f
  where f.user_id = p_owner and f.keep_until > now()
    and (p_owner = p_viewer
      or (f.shown_until > now()
        and exists (select 1 from help_people h where h.owner = p_owner and h.helper = p_viewer)
        and help_mutual(p_owner, p_viewer)));
$$;

-- The photos p_user may see now (for the watch): whose, taken when, shown until when.
create function help_photos_watch(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.user_id, 'name', p.display_name,
      'takenAt', f.taken_at, 'until', f.shown_until) order by f.shown_until desc), '[]'::jsonb)
  from help_photos f
  join help_people h on h.owner = f.user_id and h.helper = p_user
  left join profiles p on p.user_id = f.user_id
  where f.shown_until > now() and f.keep_until > now() and help_mutual(f.user_id, p_user);
$$;

-- The cron job: photos past their time are deleted even when nobody looks.
create function help_photo_purge() returns integer
language sql security definer
set search_path = public
as $$
  with d as (delete from help_photos where keep_until <= now() returning 1)
  select count(*)::integer from d;
$$;

-- The export says when the photo was taken and until when it is kept (not the image itself:
-- it is the person's own selfie from today, on their phone already).
alter function account_export(uuid) rename to account_export_m61;
create function account_export(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public, extensions
as $$
  select account_export_m61(p_user) || jsonb_build_object(
    'helpPhoto', help_photo_get(p_user));
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'help_photo_set(uuid, text, text, integer)', 'help_photo_get(uuid)',
    'help_photo_delete(uuid)', 'help_photo_show(uuid, timestamptz)',
    'help_photo_for(uuid, uuid)', 'help_photos_watch(uuid)', 'help_photo_purge()',
    'account_export(uuid)', 'account_export_m61(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
