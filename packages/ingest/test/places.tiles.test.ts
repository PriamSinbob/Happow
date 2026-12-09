import { describe, expect, it, vi } from 'vitest';
import { loadConfig, type HappowConfig, type Region } from '@happow/core';
import { runIngest } from '../src/run';
import { bboxTiles, tileTouchesOutline } from '../src/venues/tiles';
import { fixture } from './helpers';

/**
 * Contract test of the country-wide osm-places-tiles job against a recorded Overpass answer
 * (2026-12-10: a 0.1° × 0.06° tile on the Czech border, trimmed to 13 places); no live calls.
 */

const answer = fixture('places/overpass-tile.json');
const full = loadConfig();
const country = full.regions.find((r) => r.fallback)!;

/** The country region shrunk to the recorded tile, cut into 2 × 2 tiles; the job switched on. */
function setup(over: { regions?: Region[]; options?: Record<string, unknown> } = {}) {
  const region: Region = {
    ...country,
    bbox: { west: 16.2, south: 50.4, east: 16.3, north: 50.46 },
    outline: undefined,
  };
  const config: HappowConfig = {
    ...full,
    regions: [region, ...(over.regions ?? [])],
    sources: full.sources.map((s) =>
      s.id === 'osm-places-country'
        ? {
            ...s,
            enabled: true,
            options: { ...s.options, tileDeg: 0.05, maxTilesPerRun: 10, ...over.options },
          }
        : s,
    ),
  };
  return config;
}

const run = (config: HappowConfig, f: typeof fetch, sleep = vi.fn(async () => {})) =>
  runIngest({
    config,
    env: {},
    now: new Date('2026-12-10T12:00:00Z'),
    store: null,
    force: true,
    sourceIds: ['osm-places-country'],
    fetch: f,
    sleep,
    log: () => {},
  });

describe('osm-places-tiles job (dry run)', () => {
  it('reads every tile once, one at a time with a pause, each place in one tile only', async () => {
    const f = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json(JSON.parse(answer)),
    );
    const sleep = vi.fn(async () => {});
    const [summary] = await run(setup(), f as typeof fetch, sleep);
    // The north-east tile has no places; the same answer served for all four tiles counts each
    // place once, in the tile its point falls in.
    expect(summary).toMatchObject({
      sourceId: 'osm-places-country',
      status: 'ok',
      stats: { tiles: 4, tilesTotal: 4, places: 13, nextTile: 0 },
    });
    expect(f).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls).toEqual([[20000], [20000], [20000]]);
    const query = new URLSearchParams(String(f.mock.calls[0]![1]!.body)).get('data')!;
    expect(query).toContain('area["ISO3166-1"="PL"]["admin_level"="2"]->.c;');
    expect(query).toContain('["name"](area.c)(50.4,16.2,50.45,16.25);');
  });

  it('leaves places inside another region to it', async () => {
    const f = vi.fn(async () => Response.json(JSON.parse(answer)));
    const city: Region = {
      ...full.regions[0]!,
      id: 'test-town',
      fallback: false,
      center: { lat: 50.4425, lng: 16.245 },
      bbox: { west: 16.24, south: 50.44, east: 16.25, north: 50.445 },
    };
    const [summary] = await run(setup({ regions: [city] }), f as typeof fetch);
    // Five recorded places lie in the town's bbox.
    expect(summary!.stats).toMatchObject({ tiles: 4, places: 8 });
  });

  it('asks a busy server again after the backoff, then stops at a refused tile', async () => {
    let call = 0;
    const urls = full.app.osm.overpassUrls.length;
    const f = vi.fn(async () => {
      call++;
      // Every server busy on the first try; the second tile refused by all.
      if (call <= urls) return new Response('', { status: 429 });
      if (call > urls + 1) return new Response('', { status: 400 });
      return Response.json(JSON.parse(answer));
    });
    const sleep = vi.fn(async () => {});
    const [summary] = await run(setup({ options: { backoffMs: 1000 } }), f as typeof fetch, sleep);
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(summary).toMatchObject({
      status: 'ok',
      stats: { tiles: 1, nextTile: 1, stopped: expect.stringContaining('HTTP 400') },
    });
  });
});

describe('tiles', () => {
  it('cuts the country into tiles and keeps those its outline touches', () => {
    const all = bboxTiles(country.bbox, 0.5);
    const kept = all.filter((t) => tileTouchesOutline(t, country));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(all.length);
    // Every tile edge meets the next: no gaps, no overlaps.
    expect(all[1]!.west).toBe(all[0]!.east);
    expect(all.at(-1)!.north).toBe(country.bbox.north);
  });
});
