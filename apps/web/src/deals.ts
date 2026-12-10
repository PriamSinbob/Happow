import { useEffect, useState } from 'react';
import {
  areaKey,
  nextOpening,
  openState,
  parseOpeningHours,
  type DealRow,
  type LatLng,
} from '@happow/core';
import { api } from './api';
import { accessToken } from './auth';
import { config } from './config';
import { storage } from './storage';

/** A deal on a place (GET /api/places/deals, PLAN.md step 7). */
export type Deal = DealRow;

/** A deal at a time: on now (until when), or its next start ahead; null when neither. */
export type DealWhen = { on: true; until: Date | null } | { on: false; start: Date; end: Date };

const { refresh, density, places, deals: cfg } = config.app;
const cache = new Map<string, { at: number; deals: Promise<Deal[]> }>();
let version = 0;
// After a change of your own the reads carry its time, an address no cache has seen (the browser's
// and Cloudflare's both keep an area for `places.cacheMinutes`), like places.ts.
let fresh = '';
const watchers = new Set<() => void>();
const MINE = 'deals.mine';

/** Deals this device added: their adder may take them down. */
export function myDeals(): number[] {
  try {
    return JSON.parse(storage.get(MINE) ?? '[]') as number[];
  } catch {
    return [];
  }
}

function reload() {
  cache.clear();
  fresh = `&fresh=${Date.now().toString(36)}`;
  version++;
  for (const w of watchers) w();
}

function load(center: LatLng): Promise<Deal[]> {
  const k = areaKey(center, density.searchRadiusM, refresh);
  const key = `lat=${k.lat}&lng=${k.lng}&r=${k.radiusM}`;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.at + places.cacheMinutes * 60_000) return hit.deals;
  const deals = import.meta.env.VITE_SUPABASE_URL
    ? fetch(`/api/places/deals?${key}${fresh}`, fresh ? { cache: 'reload' } : undefined).then(
        async (res) => {
          if (!res.ok) throw new Error(`deals failed: ${res.status}`);
          return ((await res.json()) as { deals: Deal[] }).deals;
        },
      )
    : Promise.resolve([]);
  cache.set(key, { at: Date.now(), deals });
  deals.catch(() => cache.delete(key));
  return deals;
}

/** The deals around `center` by place id; empty while loading or when the feature is off. */
export function useDeals(center: LatLng, on: boolean): ReadonlyMap<string, Deal[]> {
  const [byPlace, setByPlace] = useState<ReadonlyMap<string, Deal[]>>(new Map());
  const [seen, setSeen] = useState(version);
  const k = areaKey(center, density.searchRadiusM, refresh);
  useEffect(() => {
    const w = () => setSeen(version);
    watchers.add(w);
    return () => void watchers.delete(w);
  }, []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    load({ lat: k.lat, lng: k.lng }).then(
      (list) => {
        if (!live) return;
        const m = new Map<string, Deal[]>();
        for (const d of list) m.set(d.placeId, [...(m.get(d.placeId) ?? []), d]);
        setByPlace(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [on, k.lat, k.lng, seen]);
  return on ? byPlace : new Map();
}

/** Whether a deal runs at `at`, else when it next starts within `deals.aheadDays`. */
export function dealWhen(deal: Deal, at: Date, timeZone: string): DealWhen | null {
  const week = parseOpeningHours(deal.hours);
  if (!week) return null;
  const s = openState(week, at, timeZone);
  if (s.open) return { on: true, until: s.closesAt };
  const next = nextOpening(week, at, timeZone, cfg.aheadDays);
  return next ? { on: false, ...next } : null;
}

export async function addDeal(placeId: string, label: string, hours: string): Promise<void> {
  const { id } = await api<{ id: number }>('places/deals', {
    token: await accessToken(),
    body: { placeId, label, hours },
  });
  storage.set(MINE, JSON.stringify([...myDeals(), id]));
  reload();
}

export async function removeDeal(id: number): Promise<void> {
  await api(`places/deals/${id}`, { token: await accessToken(), method: 'DELETE' });
  storage.set(MINE, JSON.stringify(myDeals().filter((x) => x !== id)));
  reload();
}
