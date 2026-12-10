import { describe, expect, it } from 'vitest';
import { createApi } from '../src';
import { config, env, fail, req, supabase, type Rpc } from './helpers';

/** Last seats (PLAN.md step 11): the read around the map, and the organiser releasing seats. */

function backend(rpc: Record<string, Rpc> = {}) {
  const sb = supabase({
    seats_area: () => ({ body: [{ eventId: 'e1', seats: 3, doorPrice: 40, currency: 'PLN' }] }),
    seats_set: () => ({ body: true }),
    ...rpc,
  });
  return { ...sb, api: createApi(env, { config, fetch: sb.fetch, extractor: null }) };
}

describe('last seats', () => {
  it('reads the seats left around a grid point, briefly cached', async () => {
    const res = await backend().api(req('seats?lat=51.1&lng=17.05&r=5000'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(
      `public, max-age=${config.app.lastSeats.cacheSeconds}`,
    );
    expect((await res.json()).seats).toHaveLength(1);
  });

  it('lets the organiser release seats with a door price, and says why not', async () => {
    const b = backend();
    const set = (body: object) => b.api(req('seats', { token: 'user-token', body }));
    expect((await b.api(req('seats', { body: { eventId: 'e1', seats: 3 } }))).status).toBe(401);
    expect((await set({ eventId: 'e1', seats: 3, doorPrice: 40 })).status).toBe(200);
    expect(b.call('seats_set')[0]!.args).toMatchObject({ p_seats: 3, p_price: 40 });
    expect((await set({ eventId: 'e1', seats: -1 })).status).toBe(400);
    const refused = async (code: string) =>
      backend({ seats_set: fail(code) }).api(
        req('seats', { token: 'user-token', body: { eventId: 'e1', seats: 3 } }),
      );
    expect((await refused('42501')).status).toBe(403);
    expect((await refused('HQ018')).status).toBe(409);
  });
});
