import { describe, expect, it } from 'vitest';
import { createApi } from '../src';
import { config, env, fail, req, supabase, type Rpc } from './helpers';

/** The help button (PLAN.md step 12): the list, the alert to it, the location, the watch. */

function backend(rpc: Record<string, Rpc> = {}) {
  const sb = supabase({
    help_people_get: () => ({ body: [{ id: 'u5', name: 'Ola' }] }),
    help_people_set: (a) => ({ body: (a.p_helpers as string[]).map((id) => ({ id, name: null })) }),
    help_start: () => ({
      body: { endsAt: '2026-12-10T20:00:00Z', name: 'Ala', subscriptions: [] },
    }),
    help_locate: () => ({ body: true }),
    help_end: () => ({ body: true }),
    help_watch: () => ({ body: [] }),
    ...rpc,
  });
  return { ...sb, api: createApi(env, { config, fetch: sb.fetch, extractor: null }) };
}
const user = { token: 'user-token' };
const id = '00000000-0000-4000-8000-000000000005';

describe('the help button', () => {
  it('needs an account for every part', async () => {
    expect((await backend().api(req('help'))).status).toBe(401);
    expect((await backend().api(req('help/watch'))).status).toBe(401);
  });

  it('keeps a list of up to help.maxPeople people', async () => {
    const b = backend();
    expect((await (await b.api(req('help', user))).json()).people).toHaveLength(1);
    const set = (people: string[]) => b.api(req('help/people', { ...user, body: { people } }));
    expect((await set([id])).status).toBe(200);
    expect((await set(['not-a-user'])).status).toBe(400);
    expect((await set(Array(config.app.help.maxPeople + 1).fill(id))).status).toBe(400);
  });

  it('starts the alert, takes the location, ends on I am safe', async () => {
    const b = backend();
    const start = await b.api(req('help/start', { ...user, body: { lat: 51.1, lng: 17.03 } }));
    expect(await start.json()).toEqual({ endsAt: '2026-12-10T20:00:00Z', notified: 0 });
    expect(b.call('help_start')[0]!.args).toMatchObject({ p_lat: 51.1, p_lng: 17.03 });
    expect(
      await (
        await b.api(req('help/location', { ...user, body: { lat: 51.1, lng: 17.03 } }))
      ).json(),
    ).toEqual({ on: true });
    expect((await b.api(req('help/end', { ...user, body: {} }))).status).toBe(200);
    expect((await (await b.api(req('help/watch', user))).json()).alerts).toEqual([]);
  });

  it('asks for the list first', async () => {
    const res = await backend({ help_start: fail('HQ020') }).api(
      req('help/start', { ...user, body: {} }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'no_helpers' });
  });
});
