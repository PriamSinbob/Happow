import { getRegion, type HappowConfig } from '@happow/core';
import { z } from 'zod';
import type { User } from './accounts.js';
import { ApiError, body, json, type Need } from './http.js';
import { SupabaseError } from './supabase.js';

/**
 * Last seats (PLAN.md step 11). POST /api/seats 🔑 {eventId, seats, doorPrice?, currency?} →
 * {ok}: the claimed organiser releases seats for tonight (0 ends it), within
 * `lastSeats.aheadHours` of the start; the read is GET /api/seats (area.ts).
 */
export interface SeatDeps {
  config: HappowConfig;
  need: Need;
  requireUser: (req: Request) => Promise<User>;
}

export function seatRoutes({ config, need, requireUser }: SeatDeps) {
  const cfg = config.app.lastSeats;
  return async function setSeats(req: Request): Promise<Response> {
    const user = await requireUser(req);
    const input = await body(
      req,
      z.object({
        eventId: z.string().min(1).max(200),
        seats: z.number().int().min(0).max(cfg.maxSeats),
        doorPrice: z.number().nonnegative().max(100_000).nullable().optional(),
        currency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .optional(),
      }),
    );
    try {
      await need().db.rpc('seats_set', {
        p_user: user.id,
        p_event: input.eventId,
        p_seats: input.seats,
        p_price: input.doorPrice ?? null,
        p_currency: input.doorPrice == null ? null : (input.currency ?? getRegion(config).currency),
        p_ahead_hours: cfg.aheadHours,
      });
    } catch (err) {
      if (err instanceof SupabaseError) {
        if (err.code === 'P0002') throw new ApiError(404, 'not_found');
        if (err.code === '42501') throw new ApiError(403, 'forbidden');
        if (err.code === 'HQ018') throw new ApiError(409, 'not_tonight');
      }
      throw err;
    }
    return json({ ok: true });
  };
}
