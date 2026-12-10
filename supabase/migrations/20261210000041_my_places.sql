-- The hosting face (PLAN.md step 4) lists the places an account added or changed, newest first:
-- name, kind, address, point, what it last did there and when.
create function my_places(p_user uuid, p_max integer default 100)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(y.j order by y.at desc), '[]'::jsonb) from (
    select x.j, x.at from (
    select distinct on (p.osm_id) p.osm_id, l.at,
      jsonb_build_object('id', p.osm_id, 'name', p.name, 'kind', p.kind, 'address', p.address,
        'lat', st_y(p.point::geometry), 'lng', st_x(p.point::geometry),
        'added', coalesce(p.added_by = p_user, false), 'action', l.action, 'at', l.at) as j
    from place_log l join places p on p.osm_id = l.place_id
    where l.user_id = p_user
    order by p.osm_id, l.at desc
    ) x
    order by x.at desc
    limit p_max
  ) y
$$;
-- The lookup above, by account.
create index place_log_user_idx on place_log (user_id, at desc) where user_id is not null;

revoke all on function my_places(uuid, integer) from public, anon, authenticated;
grant execute on function my_places(uuid, integer) to service_role;
