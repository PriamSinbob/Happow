import { describe, expect, it } from 'vitest';
import { createApi } from '../src';
import { config, env, fail, req, supabase } from './helpers';

/** Deals on places (PLAN.md step 7): the area read, adding and taking down. */

function backend() {
  const sb = supabase(
    {
      deals_area: () => ({
        body: [{ id: 1, placeId: 'node/1', label: 'Happy hour', hours: 'Th 17:00-19:00' }],
      }),
      deal_add: () => ({ body: 7 }),
      deal_remove: (a) => ({ body: a.p_id === 7 }),
    },
    { users: { 'user-token': { id: 'u1', email: 'ala@example.org' } } },
  );
  return { ...sb, api: createApi(env, { config, fetch: sb.fetch, extractor: null }) };
}

describe('deals', () => {
  it('reads the deals on the places grid, publicly cached', async () => {
    const b = backend();
    const res = await b.api(req('places/deals?lat=51.1&lng=17.05&r=5000'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toMatch(/^public/);
    expect((await res.json()).deals).toHaveLength(1);
    expect((await b.api(req('places/deals?lat=51.11&lng=17.05&r=5000'))).status).toBe(400);
  });

  it('adds a deal with valid hours from an account, and its adder takes it down', async () => {
    const b = backend();
    const add = (body: object, token?: string) =>
      b.api(req('places/deals', { token, body: { placeId: 'node/1', ...body } }));
    expect((await add({ label: 'Happy hour', hours: 'Th 17:00-19:00' })).status).toBe(401);
    const made = await add({ label: ' Happy hour ', hours: 'Th 17:00-19:00' }, 'user-token');
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ id: 7 });
    expect(b.call('deal_add')[0]!.args).toMatchObject({ p_label: 'Happy hour', p_place: 'node/1' });
    expect((await add({ label: 'x', hours: 'sunset-sunrise' }, 'user-token')).status).toBe(400);
    const del = (id: number) =>
      b.api(req(`places/deals/${id}`, { token: 'user-token', method: 'DELETE' }));
    expect((await del(7)).status).toBe(200);
    expect((await del(8)).status).toBe(404);
  });

  it('answers 409 when the place has its most deals', async () => {
    const sb = supabase(
      { deal_add: fail('HQ015') },
      { users: { 'user-token': { id: 'u1', email: 'ala@example.org' } } },
    );
    const api = createApi(env, { config, fetch: sb.fetch, extractor: null });
    const res = await api(
      req('places/deals', {
        token: 'user-token',
        body: { placeId: 'node/1', label: 'Happy hour', hours: 'Th 17:00-19:00' },
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'too_many_deals' });
  });

  it('lets a moderator take a deal down', async () => {
    const sb = supabase(
      { deal_remove: (a) => ({ body: a.p_id === 7 && a.p_moderator === true }) },
      { users: { 'mod-token': { id: 'u2', email: 'mod@example.org' } } },
    );
    const api = createApi(env, { config, fetch: sb.fetch, extractor: null });
    const mod = (id: string, action: string) =>
      api(req(`moderation/deals/${id}`, { token: 'mod-token', body: { action } }));
    expect((await mod('7', 'reject')).status).toBe(200);
    expect((await mod('8', 'reject')).status).toBe(404);
    expect((await mod('x', 'reject')).status).toBe(404);
  });
});
