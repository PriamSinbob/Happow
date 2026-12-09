import { useSyncExternalStore } from 'react';
import { FEATURES, type Feature } from '@happow/core';
import { config } from './config';
import { storage } from './storage';

/**
 * Feature switches, the welcome and the offers (PLAN.md step 5), kept on this device.
 *
 * A new device starts small: the features in `onboarding.on`, the rest offered one popup per
 * visit at most, by the number of app opens (`onboarding.offers`). A device that used Happow
 * before this existed keeps everything on and skips the welcome. Every feature has a switch in
 * settings, so nothing is hidden for good.
 */

interface State {
  on: Record<string, boolean>;
  opens: number;
  offered: string[];
  welcomed: boolean;
}

const KEY = 'onboarding';
let state: State | null = null;
let offeredThisVisit = false;
const listeners = new Set<() => void>();

function hadHappow(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++)
      if (localStorage.key(i)?.startsWith('happow:')) return true;
  } catch {
    /* blocked storage: a new device */
  }
  return false;
}

function read(): State {
  if (state) return state;
  try {
    const raw = storage.get(KEY);
    if (raw) return (state = { on: {}, opens: 0, offered: [], welcomed: true, ...JSON.parse(raw) });
  } catch {
    /* start again */
  }
  const before = hadHappow();
  state = {
    on: Object.fromEntries(
      FEATURES.map((f) => [f, before || config.app.onboarding.on.includes(f)]),
    ),
    opens: 0,
    offered: [],
    welcomed: before,
  };
  return state;
}

function write(next: State) {
  state = next;
  storage.set(KEY, JSON.stringify(next));
  for (const l of listeners) l();
}

/** Once per page load, before anything else writes to storage: counts the open. */
export function initFeatures() {
  const s = read();
  write({ ...s, opens: s.opens + 1 });
}

export const features = {
  on: (f: Feature) => read().on[f] ?? false,
  set(f: Feature, on: boolean) {
    const s = read();
    write({ ...s, on: { ...s.on, [f]: on } });
  },
  welcomed: () => read().welcomed,
  setWelcomed(welcomed: boolean) {
    write({ ...read(), welcomed });
  },
  /** The offer due on this visit, if any: one per visit, never on the welcome's visit. */
  due(): Feature | null {
    const s = read();
    if (offeredThisVisit || !s.welcomed) return null;
    const o = [...config.app.onboarding.offers]
      .sort((a, b) => a.afterOpens - b.afterOpens)
      .find((o) => s.opens >= o.afterOpens && !s.offered.includes(o.feature) && !s.on[o.feature]);
    return o?.feature ?? null;
  },
  /** The offer was shown: accepted turns the feature on; either way it is not offered again. */
  answer(f: Feature, accepted: boolean) {
    offeredThisVisit = true;
    const s = read();
    write({
      ...s,
      offered: [...s.offered, f],
      on: accepted ? { ...s.on, [f]: true } : s.on,
    });
  },
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The switches, live: a change in settings shows or hides the feature at once. */
export function useFeatures() {
  const s = useSyncExternalStore(subscribe, read, read);
  return { on: (f: Feature) => s.on[f] ?? false, welcomed: s.welcomed };
}
