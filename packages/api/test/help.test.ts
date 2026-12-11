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
    help_photos_watch: () => ({ body: [] }),
    help_photo_show: () => ({ status: 204, body: null }),
    help_photo_get: () => ({ body: null }),
    help_photo_set: () => ({
      body: { takenAt: '2026-12-11T10:00:00Z', keptUntil: '2026-12-12T10:00:00Z' },
    }),
    help_photo_delete: () => ({ body: true }),
    help_photo_for: () => ({ body: null }),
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

  it('shows the photo to the list from the start of the alert until a while after its end', async () => {
    const b = backend();
    await b.api(req('help/start', { ...user, body: {} }));
    const hours = config.app.help.photo.afterEndHours;
    expect(b.call('help_photo_show')[0]!.args).toMatchObject({
      p_until: new Date(Date.parse('2026-12-10T20:00:00Z') + hours * 3600_000).toISOString(),
    });
    await b.api(req('help/end', { ...user, body: {} }));
    expect(b.call('help_photo_show')).toHaveLength(2);
  });

  it('takes one small photo and refuses a large one', async () => {
    const b = backend();
    const small = btoa('x'.repeat(100));
    const res = await b.api(
      req('help/photo', { ...user, body: { image: small, mediaType: 'image/webp' } }),
    );
    expect(res.status).toBe(200);
    expect(b.call('help_photo_set')[0]!.args).toMatchObject({
      p_media: 'image/webp',
      p_keep_hours: config.app.help.photo.keepHours,
    });
    const big = 'A'.repeat(Math.ceil((config.app.help.photo.maxBytes * 4) / 3) + 8);
    const tooBig = await b.api(
      req('help/photo', { ...user, body: { image: big, mediaType: 'image/jpeg' } }),
    );
    expect(tooBig.status).toBe(413);
    expect(
      (await b.api(req('help/photo', { ...user, body: { image: small, mediaType: 'image/gif' } })))
        .status,
    ).toBe(400);
  });

  it('gives the image only when the database allows it, as bytes', async () => {
    const shown = backend({
      help_photo_for: () => ({ body: { image: btoa('abc'), mediaType: 'image/webp' } }),
    });
    const res = await shown.api(req(`help/photo/${id}`, user));
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe('abc');
    expect(shown.call('help_photo_for')[0]!.args).toMatchObject({ p_owner: id });
    expect((await backend().api(req(`help/photo/${id}`, user))).status).toBe(404);
    expect((await backend().api(req('help/photo/not-a-user', user))).status).toBe(404);
  });
});
