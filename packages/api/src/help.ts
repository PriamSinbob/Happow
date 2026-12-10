import type { HappowConfig } from '@happow/core';
import { z } from 'zod';
import type { User } from './accounts.js';
import { ApiError, body, json, noStore, type Limit, type Need } from './http.js';
import { cachedKey } from './reminders.js';
import { SupabaseError } from './supabase.js';
import { sendPush } from './webpush.js';

/**
 * The help button (PLAN.md step 12). Every route needs an account.
 * - GET /api/help → {people: [{id, name}]}: the help list, chosen in advance.
 * - POST /api/help/people {people: [userId]} → {people}: replaces it, up to `help.maxPeople`,
 *   mutual contacts only (others are left out).
 * - POST /api/help/start {lat?, lng?} → {endsAt, notified}: the alert, a web push to the list.
 * - POST /api/help/location {lat, lng} → {on}: the location while it is on.
 * - POST /api/help/end → {ok}: "I'm safe"; the alert and the location are deleted.
 * - GET /api/help/watch → {alerts: [{id, name, lat, lng, startedAt, endsAt, locatedAt}]}: the
 *   alerts of people who have you on their list, for the blinking dots.
 */
export interface HelpDeps {
  config: HappowConfig;
  need: Need;
  requireUser: (req: Request) => Promise<User>;
  limit: Limit;
  pushSecret: string | undefined;
  fetch: typeof fetch;
  now: () => Date;
}

const LABEL = {
  pl: { title: (n: string) => `${n} prosi o pomoc`, body: 'Otwórz Happow, żeby zobaczyć gdzie.' },
  en: { title: (n: string) => `${n} needs help`, body: 'Open Happow to see where.' },
};

interface Started {
  endsAt: string;
  name: string | null;
  subscriptions: { endpoint: string; p256dh: string; auth: string; lang: string }[];
}

export function helpRoutes({ config, need, requireUser, limit, pushSecret, fetch, now }: HelpDeps) {
  const cfg = config.app.help;
  const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

  async function notify(user: User, started: Started): Promise<number> {
    if (!pushSecret || !started.subscriptions.length) return 0;
    const key = await cachedKey(pushSecret);
    const app = config.app;
    const subject = app.legal.contactEmail ? `mailto:${app.legal.contactEmail}` : app.site.url;
    const name = started.name ?? '?';
    const sent = await Promise.all(
      started.subscriptions.map((s) => {
        const l = LABEL[s.lang === 'en' ? 'en' : 'pl'];
        return sendPush(
          s,
          { title: l.title(name), body: l.body, url: '/', tag: `help:${user.id}` },
          key,
          { subject, ttlSeconds: cfg.endAfterMinutes * 60, now: now(), fetch },
        ).catch(() => 'failed' as const);
      }),
    );
    return sent.filter((o) => o === 'sent').length;
  }

  return async function help(req: Request, path: string[]): Promise<Response> {
    const user = await requireUser(req);
    const { db } = need();
    const [what] = path;
    if (req.method === 'GET' && !what)
      return json({ people: await db.rpc('help_people_get', { p_user: user.id }) }, 200, noStore);
    if (req.method === 'GET' && what === 'watch' && path.length === 1)
      return json({ alerts: await db.rpc('help_watch', { p_user: user.id }) }, 200, noStore);
    if (req.method !== 'POST' || path.length !== 1) throw new ApiError(404, 'not_found');
    if (what === 'people') {
      const { people } = await body(
        req,
        z.object({ people: z.array(z.string().uuid()).max(cfg.maxPeople) }),
      );
      const list = await db.rpc('help_people_set', {
        p_user: user.id,
        p_helpers: people,
        p_max: cfg.maxPeople,
      });
      return json({ people: list }, 200, noStore);
    }
    if (what === 'start') {
      const at = await body(req, point.partial());
      await limit('help-start', user.id, 3600, cfg.startsPerHour);
      let started: Started;
      try {
        started = await db.rpc<Started>('help_start', {
          p_user: user.id,
          p_lat: at.lat ?? null,
          p_lng: at.lat === undefined ? null : (at.lng ?? null),
          p_minutes: cfg.endAfterMinutes,
        });
      } catch (err) {
        if (err instanceof SupabaseError && err.code === 'HQ020')
          throw new ApiError(409, 'no_helpers');
        throw err;
      }
      return json({ endsAt: started.endsAt, notified: await notify(user, started) }, 200, noStore);
    }
    if (what === 'location') {
      const at = await body(req, point);
      const on = await db.rpc<boolean>('help_locate', {
        p_user: user.id,
        p_lat: at.lat,
        p_lng: at.lng,
      });
      return json({ on }, 200, noStore);
    }
    if (what === 'end') {
      await db.rpc('help_end', { p_user: user.id });
      return json({ ok: true }, 200, noStore);
    }
    throw new ApiError(404, 'not_found');
  };
}
