/**
 * Step 13: the places read in pages (`skip`, migration 60) and the country-wide import's
 * replace of one tile. Uses its own test region; local or CI only.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventStore, type OsmVenue } from '@happow/ingest';
import { local, tag, url } from './dbtest';

const region = `m60-${tag}`;
const place = (id: string, lat: number, lng: number, hours: string | null): OsmVenue => ({
  osmId: `node/${tag}q${id}`,
  name: `Place ${id}`,
  kind: 'amenity=pub',
  point: { lat, lng },
  address: null,
  website: null,
  openingHours: hours,
  wheelchair: null,
  serviceTimes: null,
});

describe.skipIf(!url || !local)('places in pages', () => {
  const db = new pg.Client({ connectionString: url });
  const store = () => new EventStore(db).venues();
  const mine = <T extends { id: string }>(rows: T[]) =>
    rows.filter((r) => r.id.startsWith(`node/${tag}q`));

  beforeAll(async () => {
    await db.connect();
    await db.query('set search_path = public, extensions');
    await db.query(
      `insert into regions (id, name, timezone, center, polygon)
       values ($1, '{"pl":"Test","en":"Test"}', 'Europe/Warsaw', st_point(31, -30.5)::geography,
         st_geogfromtext('POLYGON((30 -31, 32 -31, 32 -30, 30 -30, 30 -31))'))`,
      [region],
    );
  });

  afterAll(async () => {
    await db.query('delete from regions where id = $1', [region]);
    await db.end();
  });

  it('reads pages that neither repeat nor miss a place, ties broken by id', async () => {
    // Five at the same distance and two further out; one without hours (the other read).
    const same = ['e', 'a', 'd', 'b', 'c'].map((id) => place(id, -30.49, 31, '24/7'));
    await store().replacePlaces(region, [
      ...same,
      place('f', -30.48, 31, '24/7'),
      place('g', -30.47, 31, '24/7'),
      place('h', -30.49, 31.001, null),
    ]);
    const page = async (skip: number) =>
      mine(
        (await db.query('select * from places_area(-30.5, 31, 5000, 3, 30, $1)', [skip])).rows,
      ).map((r) => r.name);
    expect([...(await page(0)), ...(await page(3)), ...(await page(6))]).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => `Place ${id}`),
    );
    // Without skip, as before.
    const all = await db.query('select * from places_area(-30.5, 31, 5000)');
    expect(mine(all.rows)).toHaveLength(7);
    const unknown = await db.query('select * from places_unknown(-30.5, 31, 5000, 10, 1)');
    expect(mine(unknown.rows)).toEqual([]);
    expect(
      mine((await db.query('select * from places_unknown(-30.5, 31, 5000, 10, 0)')).rows),
    ).toHaveLength(1);
  });

  it("replaces one tile's places and leaves the rest of the region alone", async () => {
    const tile = { west: 31, south: -30.485, east: 31.5, north: -30.46 };
    // f and g are in the tile; the tile now lists g and a new one (inside the 5 km read), so f goes.
    const res = await store().replacePlaces(
      region,
      [place('g', -30.47, 31, '24/7'), place('i', -30.465, 31.01, '24/7')],
      tile,
    );
    expect(res).toEqual({ removed: 1, kept: false });
    const left = mine((await db.query('select * from places_area(-30.5, 31, 5000)')).rows);
    expect(left.map((r) => r.name).sort()).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'g', 'i'].map((id) => `Place ${id}`),
    );
  });
});
