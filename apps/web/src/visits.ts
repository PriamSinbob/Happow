import { config } from './config';
import { storage } from './storage';

/**
 * Repeat visits look wider (PLAN.md step 8): a visit within `repeatVisit.withinHours` of the last
 * starts one step wider on the reach rail, or, already at the widest, one step later on the time
 * line. Only the visit's time is remembered, on this device; the wider reach lasts this visit.
 */
const KEY = 'visit';
const SESSION = 'happow:visit-session';

/** Where this visit starts: the radius, and minutes after now on the time line (0 = now). */
export function repeatStart(
  lastAt: number | null,
  now: number,
  radiusM: number,
  opts: { withinHours: number; laterMinutes: number; detentsM: readonly number[]; maxM: number },
): { radiusM: number; laterMin: number } {
  if (lastAt === null || now - lastAt > opts.withinHours * 3_600_000 || now < lastAt)
    return { radiusM, laterMin: 0 };
  const wider = opts.detentsM.find((d) => d > radiusM && d <= opts.maxM);
  return wider !== undefined
    ? { radiusM: wider, laterMin: 0 }
    : { radiusM, laterMin: opts.laterMinutes };
}

/**
 * This visit's start; the visit is then remembered. A reload in the same browsing session (back
 * from signing in, an app update) is no new visit, and `bare` false (opened on a shared link, a
 * day of the line) records the visit without changing the start.
 */
export function startVisit(radiusM: number, now = Date.now(), bare = true) {
  const saved = Number(storage.get(KEY));
  storage.set(KEY, String(now));
  let first = true;
  try {
    first = !sessionStorage.getItem(SESSION);
    sessionStorage.setItem(SESSION, '1');
  } catch {
    /* no session storage: every load counts */
  }
  if (!first || !bare) return { radiusM, laterMin: 0 };
  return repeatStart(Number.isFinite(saved) && saved > 0 ? saved : null, now, radiusM, {
    ...config.app.repeatVisit,
    detentsM: config.app.radius.detentsM,
    maxM: config.app.radius.maxM,
  });
}
