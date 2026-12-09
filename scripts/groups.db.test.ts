/**
 * Groups for classes and dorms: addresses and tags, the join link, events shared with a group
 * reaching people who join later, and the list of a group's events. Writes to auth.users, so
 * local or CI only.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRegion, loadConfig } from '@happow/core';
import { local, sqlFn, tag, url } from './dbtest';

const region = getRegion(loadConfig());

describe.skipIf(!url || !local)('groups in Postgres', () => {
  const db = new pg.Client({ connectionString: url });
  const fn = sqlFn(db);
  const newUser = async (name: string) => {
    const id = (
      await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [
        `${name}-${tag}@example.org`,
      ])
    ).rows[0]!.id;
    await db.query('update profiles set display_name = $2 where user_id = $1', [id, name]);
    return id;
  };
  const privateEvent = async (owner: string, id: string) =>
    db.query(
      `insert into events (id, region_id, title, category_ids, start_at, end_at, timezone, point,
         h3_r9, trust, owner_id, visibility)
       values ($1, $2, 'Party ${tag}', '{music}', now() + interval '2 hours',
         now() + interval '6 hours', 'Europe/Warsaw', st_point(17.03, 51.11)::geography, 'x',
         'community', $3, 'private')`,
      [id, region.id, owner],
    );

  let ala = '';
  let ola = '';
  let group = 0;
  const party = `grp-${tag}`;

  beforeAll(async () => {
    await db.connect();
    await db.query('set search_path = public, extensions');
    ala = await newUser('ala');
    ola = await newUser('ola');
    await privateEvent(ala, party);
  });

  afterAll(async () => {
    await db.query('delete from events where id = $1', [party]);
    await db.query('delete from auth.users where id = any ($1)', [[ala, ola]]);
    await db.end();
  });

  it('keeps addresses and tags, and counts them against the member cap', async () => {
    group = Number(
      await fn<string>('group_save($1, null, $2, $3, 100, $4, $5, 2000)', [
        ala,
        'Dorm',
        [],
        [' year 1 ', 'dorm', ''],
        [`OLA-${tag}@example.org`, 'friend@example.org', 'not-an-address'],
      ]),
    );
    const book = await fn<{ groups: { id: number; tags: string[]; emails: string[] }[] }>(
      'contacts_list($1)',
      [ala],
    );
    const g = book.groups.find((x) => x.id === group)!;
    expect(g.tags).toEqual(['dorm', 'year 1']);
    expect(g.emails).toEqual(['friend@example.org', `ola-${tag}@example.org`]);
    await expect(
      fn('group_save($1, $2, $3, null, 100, null, $4, 1)', [
        ala,
        group,
        'Dorm',
        ['a@b.pl', 'c@d.pl'],
      ]),
    ).rejects.toMatchObject({ code: 'HQ014' });
  });

  it('shares an event with the group; people who join later are invited and see it', async () => {
    expect(await fn<number>('invite_people($1, $2, $3, $4, 200)', [ala, party, [], [group]])).toBe(
      0,
    );
    expect(await fn<string[]>('group_emails($1, $2)', [ala, [group]])).toHaveLength(2);
    const token = await fn<string>('group_link_new($1, $2, $3)', [
      ala,
      group,
      `join-${tag}-0123456789`,
    ]);
    expect((await fn<{ name: string }>('group_link_info($1)', [token])).name).toBe('Dorm');
    await expect(fn('group_join($1, $2, 2000)', [ala, token])).rejects.toMatchObject({
      code: 'HQ010',
    });
    await fn('group_join($1, $2, 2000)', [ola, token]);
    // Joined: a member, a contact, the address gone from the list, invited to the party.
    const book = await fn<{ groups: { id: number; members: number; emails: string[] }[] }>(
      'contacts_list($1)',
      [ala],
    );
    const g = book.groups.find((x) => x.id === group)!;
    expect(g.members).toBe(1);
    expect(g.emails).toEqual(['friend@example.org']);
    expect(await fn<boolean>('contact_mutual($1, $2)', [ala, ola])).toBe(true);
    const groups = await fn<
      { id: number; own: boolean; events: { id: string; answer: string }[] }[]
    >('groups_with_events($1)', [ola]);
    const mine = groups.find((x) => x.id === group)!;
    expect(mine.own).toBe(false);
    expect(mine.events.map((e) => [e.id, e.answer])).toEqual([[party, 'pending']]);
  });

  it('lets a member leave', async () => {
    expect(await fn<boolean>('group_leave($1, $2)', [ola, group])).toBe(true);
    const groups = await fn<{ id: number }[]>('groups_with_events($1)', [ola]);
    expect(groups.some((x) => x.id === group)).toBe(false);
  });
});
