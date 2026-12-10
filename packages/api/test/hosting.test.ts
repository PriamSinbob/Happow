import { describe, expect, it } from 'vitest';
import { createApi } from '../src';
import { config, env, req, supabase as fake } from './helpers';

/** The hosting face (PLAN.md step 4): the places an account added or changed. */

const place = {
  id: 'node/1',
  name: 'Klub',
  kind: 'bar',
  address: 'Rynek 1',
  lat: 51.11,
  lng: 17.03,
  added: true,
  action: 'add',
  at: '2026-12-01T10:00:00Z',
};

function backend() {
  const sb = fake(
    { my_places: () => ({ body: [place] }) },
    { users: { 'user-token': { id: 'u1', email: 'ala@example.org' } } },
  );
  return { ...sb, api: createApi(env, { config, fetch: sb.fetch, extractor: null }) };
}

describe('GET /api/me/places', () => {
  it("lists the account's places, uncached", async () => {
    const b = backend();
    const res = await b.api(req('me/places', { token: 'user-token' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({ places: [place] });
    expect(b.call('my_places')[0]!.args).toEqual({ p_user: 'u1' });
  });

  it('needs a signed-in account', async () => {
    const res = await backend().api(req('me/places'));
    expect(res.status).toBe(401);
  });
});
