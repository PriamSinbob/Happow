import { useEffect, useSyncExternalStore, useState } from 'react';
import {
  nextOpening,
  openState,
  parseOpeningHours,
  type ChainRow,
  type ChainStopRow,
  type ChainSummaryRow,
} from '@happow/core';
import { api } from './api';
import { accessToken } from './auth';
import { storage } from './storage';

/**
 * Chains (PLAN.md step 10): events and places linked into one evening route. A stop counts as
 * visited when the person taps "I'm here" there; that stays on this device (no stamps yet).
 */

const VISITED = 'chains.visited';
const watchers = new Set<() => void>();
let visited = read();

function read(): readonly string[] {
  try {
    const v: unknown = JSON.parse(storage.get(VISITED) ?? '[]');
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
}

/** A stop's key: the same event or place counts in every chain it is part of. */
export const stopKey = (s: Pick<ChainStopRow, 'type' | 'id'>) => `${s.type}:${s.id}`;

/** "I'm here" at an event or a place: visited in every chain that has it. */
export function markVisited(key: string): void {
  if (visited.includes(key)) return;
  // The newest few hundred are plenty: old evenings drop off.
  visited = [...visited, key].slice(-500);
  storage.set(VISITED, JSON.stringify(visited));
  for (const w of watchers) w();
}

export function useVisited(): readonly string[] {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    () => visited,
  );
}

export const loadChain = (id: number) => api<ChainRow>(`chains/${id}`);

/** The chains an event is a stop of (the chip on its card); empty while off or loading. */
export function useChainsFor(eventId: string, on: boolean): ChainSummaryRow[] {
  const [list, setList] = useState<{ id: string; chains: ChainSummaryRow[] }>({
    id: '',
    chains: [],
  });
  useEffect(() => {
    if (!on || !import.meta.env.VITE_SUPABASE_URL) return;
    let live = true;
    api<{ chains: ChainSummaryRow[] }>(`chains?event=${encodeURIComponent(eventId)}`).then(
      (r) => live && setList({ id: eventId, chains: r.chains }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [eventId, on]);
  return on && list.id === eventId ? list.chains : [];
}

export async function myChains(): Promise<ChainSummaryRow[]> {
  return (await api<{ chains: ChainSummaryRow[] }>('me/chains', { token: await accessToken() }))
    .chains;
}

export async function saveChain(chain: {
  id?: number;
  name: string;
  stops: ({ eventId: string } | { placeId: string })[];
}): Promise<number> {
  return (await api<{ id: number }>('chains', { token: await accessToken(), body: chain })).id;
}

export async function removeChain(id: number): Promise<void> {
  await api(`chains/${id}`, { token: await accessToken(), method: 'DELETE' });
}

/**
 * Whether a stop can still be gone to: an event not over or called off, a place open now or
 * opening later today.
 */
export function stopOpen(s: ChainStopRow, now: Date, timeZone: string): boolean {
  if (s.type === 'event') return !s.cancelled && Date.parse(s.endAt) > now.getTime();
  const week = s.openingHours ? parseOpeningHours(s.openingHours) : null;
  if (!week) return false;
  return openState(week, now, timeZone).open || nextOpening(week, now, timeZone, 1) !== null;
}

/** The first stop not visited yet that can still be gone to. */
export function nextStop(
  chain: ChainRow,
  seen: readonly string[],
  now: Date,
  timeZone: string,
): ChainStopRow | null {
  return chain.stops.find((s) => !seen.includes(stopKey(s)) && stopOpen(s, now, timeZone)) ?? null;
}
