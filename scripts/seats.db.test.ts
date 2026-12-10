/**
 * Last seats (PLAN.md step 11): only the claimed organiser, only tonight; the area read shows
 * seats only while some are left. Writes to auth.users, so local or CI only.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRegion, loadConfig } from '@happow/core';
import { local, sqlFn, tag, url } from './dbtest';

const region = getRegion(loadConfig());

describe.skipIf(!url || !local)('last seats in Postgres', () => {
  const db = new pg.Client({ connectionString: url });
  const fn = sqlFn(db);
  const tonight = `${tag}-seats-tonight`;
  const later = `${tag}-seats-later`;
  let org = '';
  let ola = '';

  beforeAll(async () => {
    await db.connect();
    await db.query('set search_path = public, extensions');
    const user = async (name: string) =>
      (
        await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [
          `${name}-${tag}@example.org`,
        ])
      ).rows[0]!.id;
    org = await user('org');
    ola = await user('ola');
    for (const [id, hours] of [
      [tonight, 2],
      [later, 72],
    ] as const) {
      await db.query(
        `insert into events (id, region_id, title, category_ids, start_at, end_at, timezone,
           point, h3_r9, trust)
         values ($1, $2, 'Gig ${tag}', '{music}', now() + make_interval(hours => $3),
           now() + make_interval(hours => $3 + 2), 'Europe/Warsaw',
           st_point(17.03, 51.11)::geography, 'x', 'community')`,
        [id, region.id, hours],
      );
      await db.query(
        `insert into claims (user_id, kind, event_id, organiser_name, method, code, status,
           decided_at)
         values ($1, 'event', $2, 'Klub ${tag}', 'moderator', 'c', 'approved', now())`,
        [org, id],
      );
    }
  });

  afterAll(async () => {
    await db.query('delete from events where id = any($1)', [[tonight, later]]);
    await db.query('delete from auth.users where id = any($1)', [[org, ola]]);
    await db.end();
  });

  const set = (user: string, event: string, seats: number) =>
    fn("seats_set($1, $2, $3, 40, 'PLN', 12)", [user, event, seats]);
  const area = async () =>
    (await fn<{ eventId: string; seats: number }[]>('seats_area(51.11, 17.03, 500)')).filter(
      (s) => s.eventId === tonight,
    );

  it('lets only the organiser release seats, tonight, and shows them while some are left', async () => {
    await expect(set(ola, tonight, 3)).rejects.toMatchObject({ code: '42501' });
    await expect(set(org, later, 3)).rejects.toMatchObject({ code: 'HQ018' });
    expect(await set(org, tonight, 3)).toBe(true);
    expect(await area()).toEqual([{ eventId: tonight, seats: 3, doorPrice: 40, currency: 'PLN' }]);
    await set(org, tonight, 0);
    expect(await area()).toEqual([]);
    const exported = await fn<{ seats: unknown[] }>('account_export($1)', [org]);
    expect(exported.seats).toHaveLength(1);
  });
});
