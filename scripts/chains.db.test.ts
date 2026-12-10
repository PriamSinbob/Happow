/**
 * Chains (PLAN.md step 10): only the adder (or organiser) of an event links it, any place may be
 * a stop, the chain reads back in order without private events, and the export lists it.
 * Writes to auth.users, so local or CI only.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRegion, loadConfig } from '@happow/core';
import { local, sqlFn, tag, url } from './dbtest';

const region = getRegion(loadConfig());

describe.skipIf(!url || !local)('chains in Postgres', () => {
  const db = new pg.Client({ connectionString: url });
  const fn = sqlFn(db);
  const ev = `${tag}-chain-ev`;
  const other = `${tag}-chain-other`;
  const place = `node/${tag}c`;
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
    for (const id of [ev, other])
      await db.query(
        `insert into events (id, region_id, title, category_ids, start_at, end_at, timezone,
           point, h3_r9, trust)
         values ($1, $2, 'Show ${tag}', '{music}', now() + interval '1 hour',
           now() + interval '3 hours', 'Europe/Warsaw', st_point(17.03, 51.11)::geography, 'x',
           'community')`,
        [id, region.id],
      );
    // Ala added the first event.
    await db.query(
      `insert into submissions (id, kind, status, submitter_hash, user_id, event_id, reviewed_at)
       values ($1, 'user', 'approved', $2, $3, $4, now())`,
      [randomUUID(), `hash-${tag}`, ala, ev],
    );
    await db.query(
      `insert into places (osm_id, region_id, name, kind, point, opening_hours)
       values ($1, $2, 'Bar ${tag}', 'amenity=bar', st_point(17.031, 51.111)::geography, '24/7')`,
      [place, region.id],
    );
  });

  afterAll(async () => {
    await db.query('delete from chains where created_by = any($1)', [[ala, ola]]);
    await db.query('delete from submissions where event_id = $1', [ev]);
    await db.query('delete from events where id = any($1)', [[ev, other]]);
    await db.query('delete from places where osm_id = $1', [place]);
    await db.query('delete from auth.users where id = any($1)', [[ala, ola]]);
    await db.end();
  });

  const save = (user: string, stops: object[], id: string | null = null, max = 50) =>
    fn<string>("chain_save($1, $2, 'Night', $3::jsonb, 12, $4)", [
      user,
      id,
      JSON.stringify(stops),
      max,
    ]);

  it('links your own events and any place, and reads back in order', async () => {
    const id = await save(ala, [{ placeId: place }, { eventId: ev }]);
    const chain = await fn<{ name: string; stops: { type: string; id: string }[] }>(
      'chain_get($1)',
      [id],
    );
    expect(chain.stops.map((s) => [s.type, s.id])).toEqual([
      ['place', place],
      ['event', ev],
    ]);
    expect(await fn<{ id: number }[]>('chains_for($1)', [ev])).toHaveLength(1);
    expect(await fn<unknown[]>('my_chains($1)', [ala])).toHaveLength(1);
    const exported = await fn<{ chains: { stops: unknown[] }[] }>('account_export($1)', [ala]);
    expect(exported.chains[0]!.stops).toHaveLength(2);
  });

  it('refuses events that are not yours, someone else changing it, and a full account', async () => {
    await expect(save(ala, [{ eventId: other }, { placeId: place }])).rejects.toMatchObject({
      code: '42501',
    });
    await expect(save(ola, [{ eventId: ev }, { placeId: place }])).rejects.toMatchObject({
      code: '42501',
    });
    const id = await save(ala, [{ eventId: ev }, { placeId: place }]);
    await expect(save(ola, [{ placeId: place }, { placeId: place }], id)).rejects.toMatchObject({
      code: 'P0002',
    });
    await expect(
      save(ala, [{ placeId: place }, { placeId: place }], null, 1),
    ).rejects.toMatchObject({ code: 'HQ017' });
    expect(await fn('chain_remove($1, $2)', [ola, id])).toBe(false);
    expect(await fn('chain_remove($1, $2)', [ala, id])).toBe(true);
    expect(await fn('chain_get($1)', [id])).toBeNull();
  });
});
