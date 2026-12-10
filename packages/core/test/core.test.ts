import { describe, expect, it } from 'vitest';
import seedJson from '../../../data/seed/wroclaw.events.json';
import {
  circleRing,
  compareByDistanceThenStart,
  dayBounds,
  daysBounds,
  distanceM,
  getRegion,
  isRunning,
  loadConfig,
  nearby,
  regionAt,
  regionCity,
  regionForPoint,
  resolveEnd,
} from '../src/index.js';
import { materializeSeed } from '../src/seed.js';

const config = loadConfig();

describe('config', () => {
  it('loads and cross-checks every config file', () => {
    expect(config.categories).toHaveLength(14);
    expect(getRegion(config).id).toBe(config.app.defaultRegion);
    expect(getRegion(config, 'nope').id).toBe(config.app.defaultRegion);
  });

  it('finds the region a point is in, the nearest centre where two overlap', () => {
    const base = getRegion(config);
    const at = (id: string, lat: number, lng: number) => ({
      ...base,
      id,
      center: { lat, lng },
      bbox: { west: lng - 0.5, south: lat - 0.5, east: lng + 0.5, north: lat + 0.5 },
    });
    const two = { regions: [at('a', 50, 17), at('b', 50, 17.6)] };
    expect(regionAt(two, { lat: 50, lng: 16.6 })?.id).toBe('a');
    expect(regionAt(two, { lat: 50, lng: 17.4 })?.id).toBe('b');
    expect(regionAt(two, { lat: 52, lng: 21 })).toBeNull();
  });

  it('picks the fallback region only where no other region holds the point, inside its outline', () => {
    const country = config.regions.find((r) => r.fallback)!;
    const city = getRegion(config);
    expect(regionAt(config, city.center)?.id).toBe(city.id);
    expect(regionAt(config, country.center)?.id).toBe(country.id);
    // Inside the country's bbox, outside its outline (a neighbour's city): no region.
    expect(regionAt(config, { lat: 49.84, lng: 24.03 })).toBeNull();
    // The asked region wins only when it holds the point and is not the fallback.
    expect(regionForPoint(config, city.center, country.id)?.id).toBe(city.id);
    expect(regionForPoint(config, country.center, city.id)?.id).toBe(country.id);
    expect(regionCity(country)).toBeNull();
  });
});

describe('geo', () => {
  it('measures distances', () => {
    const a = { lat: 51.1099, lng: 17.032 };
    expect(distanceM(a, a)).toBe(0);
    // 0.01° of latitude ≈ 1.11 km
    expect(distanceM(a, { lat: 51.1199, lng: 17.032 })).toBeCloseTo(1112, -1);
  });

  it('draws a closed circle whose vertices sit on the radius', () => {
    const c = { lat: 51.11, lng: 17.03 };
    const ring = circleRing(c, 500, 32);
    expect(ring).toHaveLength(33);
    expect(ring[0]).toEqual(ring[32]);
    for (const [lng, lat] of ring) expect(distanceM(c, { lat, lng })).toBeCloseTo(500, 0);
  });
});

describe('events', () => {
  it('estimates a missing end from the longest category default', () => {
    const start = new Date('2026-10-20T10:00:00Z');
    const d = (c: string) => ({ music: 150, food: 180 })[c];
    expect(resolveEnd(start, null, ['music', 'food'], d)).toEqual({
      endAt: new Date('2026-10-20T13:00:00Z'),
      endEstimated: true,
    });
    const end = new Date('2026-10-20T11:00:00Z');
    expect(resolveEnd(start, end, ['music'], d)).toEqual({ endAt: end, endEstimated: false });
  });

  it('sorts by distance, then start time for events at the same spot', () => {
    const list = [
      { distanceM: 300, startAt: '2026-10-20T10:00:00Z' },
      { distanceM: 100, startAt: '2026-10-20T12:00:00Z' },
      { distanceM: 102, startAt: '2026-10-20T11:00:00Z' },
    ].sort(compareByDistanceThenStart);
    expect(list.map((e) => e.startAt)).toEqual([
      '2026-10-20T11:00:00Z',
      '2026-10-20T12:00:00Z',
      '2026-10-20T10:00:00Z',
    ]);
  });
});

describe('seed', () => {
  const region = getRegion(config);
  const now = new Date('2026-10-20T14:02:00Z');
  const events = materializeSeed(
    seedJson,
    region,
    config.categories,
    now,
    config.app.h3.eventResolution,
  );

  it('has every seed event, valid and inside the region', () => {
    expect(events).toHaveLength(seedJson.events.length);
    for (const e of events) {
      expect(e.point.lat).toBeGreaterThan(region.bbox.south);
      expect(e.point.lat).toBeLessThan(region.bbox.north);
      expect(e.point.lng).toBeGreaterThan(region.bbox.west);
      expect(e.point.lng).toBeLessThan(region.bbox.east);
      expect(new Date(e.endAt) > new Date(e.startAt)).toBe(true);
      expect(e.h3r9).toMatch(/^89/);
    }
  });

  it('always has something running now within the default radius of the centre', () => {
    const close = nearby(events, region.center, config.app.radius.defaultM);
    expect(close.length).toBeGreaterThan(2);
    expect(close.some((e) => isRunning(e, now))).toBe(true);
  });
});

describe('dayBounds', () => {
  it('uses the region timezone, including DST days', () => {
    const { start, end } = dayBounds(new Date('2026-10-20T23:30:00Z'), 'Europe/Warsaw');
    expect(start.toISOString()).toBe('2026-10-20T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-10-21T21:59:59.999Z');
    const dst = dayBounds(new Date('2026-10-25T12:00:00Z'), 'Europe/Warsaw');
    expect(dst.start.toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(dst.end.toISOString()).toBe('2026-10-25T22:59:59.999Z');
  });
});

describe('daysBounds', () => {
  it('steps by calendar day, so DST weeks are 167 or 169 hours long', () => {
    // Week of the autumn change (25 Oct 2026): one 25-hour day.
    const autumn = daysBounds(new Date('2026-10-20T10:00:00Z'), 'Europe/Warsaw', 7);
    expect(autumn.start.toISOString()).toBe('2026-10-19T22:00:00.000Z');
    expect(autumn.end.toISOString()).toBe('2026-10-26T22:59:59.999Z');
    expect((autumn.end.getTime() + 1 - autumn.start.getTime()) / 3_600_000).toBe(169);
    // Week of the spring change (29 Mar 2026): one 23-hour day.
    const spring = daysBounds(new Date('2026-03-27T10:00:00Z'), 'Europe/Warsaw', 7);
    expect(spring.end.toISOString()).toBe('2026-04-02T21:59:59.999Z');
    expect((spring.end.getTime() + 1 - spring.start.getTime()) / 3_600_000).toBe(167);
    // One day is the same as dayBounds.
    const d = new Date('2026-10-25T12:00:00Z');
    expect(daysBounds(d, 'Europe/Warsaw', 1)).toEqual(dayBounds(d, 'Europe/Warsaw'));
  });
});
