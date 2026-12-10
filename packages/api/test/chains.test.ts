import { describe, expect, it } from 'vitest';
import { createApi } from '../src';
import { config, env, fail, req, supabase, type Rpc } from './helpers';

/** Chains (PLAN.md step 10): reading one, the chips of an event, making and taking down. */

const chain = { id: 3, name: 'Gallery night', stops: [] };

function backend(rpc: Record<string, Rpc> = {}) {
  const sb = supabase({
    chain_get: (a) => ({ body: a.p_id === 3 ? chain : null }),
    chains_for: () => ({ body: [{ id: 3, name: 'Gallery night', stops: 2 }] }),
    my_chains: () => ({ body: [{ id: 3, name: 'Gallery night', stops: 2 }] }),
    chain_save: (a) => ({ body: a.p_id ?? 3 }),
    chain_remove: (a) => ({ body: a.p_id === 3 }),
    ...rpc,
  });
  return { ...sb, api: createApi(env, { config, fetch: sb.fetch, extractor: null }) };
}
const stops = [{ eventId: 'e1' }, { placeId: 'node/1' }];

describe('chains', () => {
  it('reads a chain and the chains of an event without an account', async () => {
    const b = backend();
    expect(await (await b.api(req('chains/3'))).json()).toEqual(chain);
    expect((await b.api(req('chains/4'))).status).toBe(404);
    expect((await (await b.api(req('chains?event=e1'))).json()).chains).toHaveLength(1);
    expect((await b.api(req('chains'))).status).toBe(400);
  });

  it('makes, changes and takes down a chain from an account', async () => {
    const b = backend();
    const save = (body: object, token?: string) => b.api(req('chains', { token, body }));
    expect((await save({ name: 'x', stops })).status).toBe(401);
    expect((await save({ name: 'Gallery night', stops }, 'user-token')).status).toBe(201);
    expect(b.call('chain_save')[0]!.args).toMatchObject({ p_id: null, p_stops: stops });
    expect((await save({ id: 3, name: 'Gallery night', stops }, 'user-token')).status).toBe(200);
    expect((await save({ name: 'One', stops: [stops[0]] }, 'user-token')).status).toBe(400);
    expect(
      (await (await b.api(req('me/chains', { token: 'user-token' }))).json()).chains,
    ).toHaveLength(1);
    const del = (id: number) =>
      b.api(req(`chains/${id}`, { token: 'user-token', method: 'DELETE' }));
    expect((await del(3)).status).toBe(200);
    expect((await del(4)).status).toBe(404);
  });

  it('refuses events that are not yours and a full account', async () => {
    const mine = (code: string) =>
      backend({ chain_save: fail(code) }).api(
        req('chains', { token: 'user-token', body: { name: 'x', stops } }),
      );
    expect((await mine('42501')).status).toBe(403);
    expect((await mine('P0002')).status).toBe(404);
    const full = await mine('HQ017');
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: 'too_many_chains' });
  });
});
