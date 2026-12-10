/**
 * Deals on places (PLAN.md step 7): adding within the cap, the area read, taking down by the
 * adder or a moderator, the place log and the export. Writes to auth.users, so local or CI only.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRegion, loadConfig } from '@happow/core';
import { local, sqlFn, tag, url } from './dbtest';

const region = getRegion(loadConfig());

describe.skipIf(!url || !local)('deals in Postgres', () => {
  const db = new pg.Client({ connectionString: url });
  const fn = sqlFn(db);
  const place = `node/${tag}d`;
  let ala = '';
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
    ala = await user('ala');
    ola = await user('ola');
    await db.query(
      `insert into places (osm_id, region_id, name, kind, point, opening_hours)
       values ($1, $2, 'Bar ${tag}', 'amenity=bar', st_point(17.03, 51.11)::geography, '24/7')`,
      [place, region.id],
    );
  });

  afterAll(async () => {
    await db.query('delete from places where osm_id = $1', [place]);
    await db.query('delete from place_log where place_id = $1', [place]);
    await db.query('delete from auth.users where id = any($1)', [[ala, ola]]);
    await db.end();
  });

  it('adds deals up to the cap, reads them around the place and logs them', async () => {
    const id = await fn<string>("deal_add($1, $2, 'Happy hour', 'Th 17:00-19:00', 2)", [
      ala,
      place,
    ]);
    await fn("deal_add($1, $2, 'Lunch', 'Mo-Fr 12:00-15:00', 2)", [ala, place]);
    await expect(fn("deal_add($1, $2, 'More', '24/7', 2)", [ala, place])).rejects.toMatchObject({
      code: 'HQ015',
    });
    await expect(fn("deal_add($1, 'node/none', 'x', '24/7', 2)", [ala])).rejects.toMatchObject({
      code: 'P0002',
    });
    const area = await fn<{ id: number; placeId: string }[]>('deals_area(51.11, 17.03, 500)');
    expect(area.filter((d) => d.placeId === place)).toHaveLength(2);
    const log = await db.query("select * from place_log where place_id = $1 and action = 'deal'", [
      place,
    ]);
    expect(log.rowCount).toBe(2);
    // Only its adder or a moderator takes it down.
    expect(await fn('deal_remove($1, $2)', [ola, id])).toBe(false);
    expect(await fn('deal_remove($1, $2)', [ala, id])).toBe(true);
    expect(await fn('deal_remove($1, $2)', [ala, id])).toBe(false);
    const left = await fn<{ placeId: string }[]>('deals_area(51.11, 17.03, 500)');
    expect(left.filter((d) => d.placeId === place)).toHaveLength(1);
    const lunch = left.find((d) => d.placeId === place) as unknown as { id: number };
    expect(await fn('deal_remove(null, $1, true)', [lunch.id])).toBe(true);
    const exported = await fn<{ deals: unknown[] }>('account_export($1)', [ala]);
    expect(exported.deals).toHaveLength(2);
  });
});
