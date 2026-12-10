import { createContext, useContext, useEffect, useState } from 'react';
import { areaKey, type LatLng, type SeatRow } from '@happow/core';
import { api } from './api';
import { accessToken } from './auth';
import { config, region } from './config';

/**
 * Last seats (PLAN.md step 11): events with seats left tonight around the map, read often (seats
 * go fast). Rows, cards and pins read them through `SeatsContext`.
 */
const { refresh, density, lastSeats } = config.app;
// After your own change the next read carries its time, past the caches (like places.ts).
let fresh = '';
let version = 0;
const watchers = new Set<() => void>();

export const SeatsContext = createContext<ReadonlyMap<string, SeatRow>>(new Map());

/** An event's seats left, while there are any and it has not ended. */
export function useSeatsOf(ev: { id: string; endAt: string }, now: Date): SeatRow | null {
  const s = useContext(SeatsContext).get(ev.id);
  return s && s.seats > 0 && Date.parse(ev.endAt) > now.getTime() ? s : null;
}

/** The seats left around `center`, by event id; re-read every `lastSeats.cacheSeconds`. */
export function useSeats(center: LatLng, now: Date): ReadonlyMap<string, SeatRow> {
  const [byEvent, setByEvent] = useState<ReadonlyMap<string, SeatRow>>(new Map());
  const [seen, setSeen] = useState(version);
  const k = areaKey(center, density.searchRadiusM, refresh);
  // A new read once the cache lapses: the minute clock, rounded to the cache time.
  const tick = Math.floor(now.getTime() / (lastSeats.cacheSeconds * 1000));
  useEffect(() => {
    const w = () => setSeen(version);
    watchers.add(w);
    return () => void watchers.delete(w);
  }, []);
  useEffect(() => {
    if (!import.meta.env.VITE_SUPABASE_URL) return;
    let live = true;
    fetch(
      `/api/seats?lat=${k.lat}&lng=${k.lng}&r=${k.radiusM}${fresh}`,
      fresh ? { cache: 'reload' } : undefined,
    )
      // A failed read keeps what was shown: seats are not taken away by an error.
      .then((res) => {
        if (!res.ok) throw new Error(`seats failed: ${res.status}`);
        return res.json() as Promise<{ seats: SeatRow[] }>;
      })
      .then(
        ({ seats }) => live && setByEvent(new Map(seats.map((s) => [s.eventId, s]))),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [k.lat, k.lng, k.radiusM, tick, seen]);
  return byEvent;
}

/** The organiser releases seats for tonight (0 ends it). */
export async function setSeats(
  eventId: string,
  seats: number,
  doorPrice: number | null,
): Promise<void> {
  await api('seats', {
    token: await accessToken(),
    body: { eventId, seats, doorPrice, currency: region.currency },
  });
  fresh = `&fresh=${Date.now().toString(36)}`;
  version++;
  for (const w of watchers) w();
}
