import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HelpAlertRow, HelpPersonRow } from '@happow/core';
import { api } from './api';
import { accessToken } from './auth';
import { config } from './config';
import { storage } from './storage';

/**
 * The help button (PLAN.md step 12): the help list, the alert this device started, and the alerts
 * of people who have you on their list. The location is sent only while your alert is on.
 */
const { help: cfg } = config.app;
const ACTIVE = 'help.active';
const watchers = new Set<() => void>();
let active = readActive();

function readActive(): string | null {
  const v = storage.get(ACTIVE);
  return v && Date.parse(v) > Date.now() ? v : null;
}

function setActive(endsAt: string | null) {
  active = endsAt;
  if (endsAt) storage.set(ACTIVE, endsAt);
  else storage.set(ACTIVE, '');
  for (const w of watchers) w();
}

/** When this device's alert ends; null while none is on. */
export function useHelpActive(): string | null {
  const v = useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    () => active,
  );
  return v && Date.parse(v) > Date.now() ? v : null;
}

const token = async () => ({ token: await accessToken() });

export async function loadHelpPeople(): Promise<HelpPersonRow[]> {
  return (await api<{ people: HelpPersonRow[] }>('help', await token())).people;
}

export async function saveHelpPeople(ids: string[]): Promise<HelpPersonRow[]> {
  return (
    await api<{ people: HelpPersonRow[] }>('help/people', {
      ...(await token()),
      body: { people: ids },
    })
  ).people;
}

/** Sends the alert to the help list; gives how many phones were told. */
export async function startHelp(at: { lat: number; lng: number } | null): Promise<number> {
  const r = await api<{ endsAt: string; notified: number }>('help/start', {
    ...(await token()),
    body: at ?? {},
  });
  setActive(r.endsAt);
  return r.notified;
}

/** "I'm safe": the alert and the location are deleted. */
export async function endHelp(): Promise<void> {
  setActive(null);
  await api('help/end', { ...(await token()), body: {} });
}

/**
 * While this device's alert is on: the location every `help.updateSeconds`, and the alert ends
 * on the device when its time is up.
 */
export function useHelpLocation(endsAt: string | null): void {
  useEffect(() => {
    if (!endsAt) return;
    let last = 0;
    const send = (p: GeolocationPosition) => {
      if (Date.now() - last < cfg.updateSeconds * 1000) return;
      last = Date.now();
      void token()
        .then((t) =>
          api<{ on: boolean }>('help/location', {
            ...t,
            body: { lat: p.coords.latitude, lng: p.coords.longitude },
          }),
        )
        .then(
          (r) => !r.on && setActive(null),
          () => {},
        );
    };
    const id = navigator.geolocation?.watchPosition(send, () => {}, {
      enableHighAccuracy: true,
      maximumAge: cfg.updateSeconds * 1000,
    });
    const end = setTimeout(() => setActive(null), Date.parse(endsAt) - Date.now());
    return () => {
      if (id !== undefined) navigator.geolocation.clearWatch(id);
      clearTimeout(end);
    };
  }, [endsAt]);
}

/** The alerts of people who have you on their list, looked at every `help.updateSeconds`. */
export function useHelpWatch(on: boolean): HelpAlertRow[] {
  const [alerts, setAlerts] = useState<HelpAlertRow[]>([]);
  useEffect(() => {
    if (!on) {
      setAlerts([]);
      return;
    }
    let live = true;
    const look = () =>
      void token()
        .then((t) => api<{ alerts: HelpAlertRow[] }>('help/watch', t))
        .then(
          (r) => live && setAlerts(r.alerts),
          () => {},
        );
    look();
    const id = setInterval(look, cfg.updateSeconds * 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [on]);
  return alerts;
}
