import { describe, expect, it } from 'vitest';
import { liftInside, rowToEvent, type EventRow } from '../src';

const row = (rules: object): EventRow =>
  ({
    id: 'e1',
    title: 'Party',
    category_ids: ['music'],
    start_at: '2026-12-10T20:00:00Z',
    end_at: '2026-12-11T01:00:00Z',
    end_estimated: false,
    timezone: 'Europe/Warsaw',
    venue_id: null,
    venue_name: null,
    venue_address: null,
    lat: 51.1,
    lng: 17.03,
    h3_r9: 'x',
    price_min: null,
    price_max: null,
    currency: null,
    is_free: true,
    rules,
    official_url: null,
    ticket_url: null,
    status: 'scheduled',
    trust: 'community',
    confidence: 1,
    last_seen_at: '2026-12-10T19:00:00Z',
    distance_m: null,
  }) as EventRow;

describe('where inside', () => {
  it('is lifted out of rules, which keep only their text', () => {
    const inside = { floor: 7, side: 'right', from: 'lift', flat: '72' } as const;
    const lifted = liftInside(row({ pets: 'allowed', inside }));
    expect(lifted.rules).toEqual({ pets: 'allowed' });
    expect(lifted.inside).toEqual(inside);
    expect(rowToEvent(row({ inside })).inside).toEqual(inside);
    expect(rowToEvent(row({ inside })).rules).toEqual({});
  });

  it('leaves rows without it as they are', () => {
    const r = row({ pets: 'allowed' });
    expect(liftInside(r)).toBe(r);
    expect(rowToEvent(r).inside).toBeUndefined();
  });
});
