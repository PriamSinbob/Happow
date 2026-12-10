import type { HappowConfig } from '@happow/core';
import { z } from 'zod';
import type { User } from './accounts.js';
import { ApiError, body, json, noStore, type Need } from './http.js';
import { SupabaseError } from './supabase.js';

/**
 * Chains (PLAN.md step 10): events and places linked into one evening route by an organiser, or
 * by the adder of the events.
 * - GET /api/chains/:id → {id, name, stops: ChainStopRow[]}: public.
 * - GET /api/chains?event=<id> → {chains: [{id, name, stops}]}: the chains the event is a stop of.
 * - GET /api/me/chains 🔑 → {chains: [{id, name, stops}]}: the account's own.
 * - POST /api/chains 🔑 {id?, name, stops: [{eventId} | {placeId}]} → {id}: creates or replaces.
 * - DELETE /api/chains/:id 🔑 → {ok}: its creator takes it down.
 * A stop counts as visited on the person's own "I'm here", kept on the device.
 */
export interface ChainDeps {
  config: HappowConfig;
  need: Need;
  requireUser: (req: Request) => Promise<User>;
}

export function chainRoutes({ config, need, requireUser }: ChainDeps) {
  const cfg = config.app.chains;
  const stop = z.union([
    z.object({ eventId: z.string().min(1).max(200) }).strict(),
    z.object({ placeId: z.string().min(1).max(64) }).strict(),
  ]);

  async function chains(req: Request, path: string[]): Promise<Response> {
    const { db } = need();
    if (req.method === 'GET' && !path.length) {
      const event = new URL(req.url).searchParams.get('event');
      if (!event) throw new ApiError(400, 'invalid_input', 'event');
      const list = await db.rpc<unknown>('chains_for', { p_event: event });
      return json({ chains: list }, 200, noStore);
    }
    const id = path.length === 1 ? Number(path[0]) : NaN;
    if (req.method === 'GET') {
      if (!Number.isInteger(id)) throw new ApiError(404, 'not_found');
      const chain = await db.rpc<unknown>('chain_get', { p_id: id });
      if (!chain) throw new ApiError(404, 'not_found');
      return json(chain, 200, noStore);
    }
    const user = await requireUser(req);
    if (req.method === 'POST' && !path.length) {
      const input = await body(
        req,
        z.object({
          id: z.number().int().positive().optional(),
          name: z.string().trim().min(1).max(cfg.nameMaxChars),
          stops: z
            .array(stop)
            .min(2)
            .max(cfg.maxStops)
            .refine(
              (s) => new Set(s.map((x) => JSON.stringify(x))).size === s.length,
              'each stop once',
            ),
        }),
      );
      try {
        const saved = await db.rpc<number>('chain_save', {
          p_user: user.id,
          p_id: input.id ?? null,
          p_name: input.name,
          p_stops: input.stops,
          p_max_stops: cfg.maxStops,
          p_max_chains: cfg.maxPerAccount,
        });
        return json({ id: saved }, input.id ? 200 : 201);
      } catch (err) {
        if (err instanceof SupabaseError) {
          if (err.code === 'P0002') throw new ApiError(404, 'not_found');
          if (err.code === '42501') throw new ApiError(403, 'forbidden');
          if (err.code === 'HQ017') throw new ApiError(409, 'too_many_chains');
        }
        throw err;
      }
    }
    if (req.method === 'DELETE' && Number.isInteger(id)) {
      if (!(await db.rpc<boolean>('chain_remove', { p_user: user.id, p_id: id })))
        throw new ApiError(404, 'not_found');
      return json({ ok: true });
    }
    throw new ApiError(404, 'not_found');
  }

  async function mine(req: Request): Promise<Response> {
    const user = await requireUser(req);
    const list = await need().db.rpc<unknown>('my_chains', { p_user: user.id });
    return json({ chains: list }, 200, noStore);
  }

  return { chains, mine };
}
