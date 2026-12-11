import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HelpAlertRow, HelpPersonRow, HelpPhotoRow, HelpPhotoShownRow } from '@happow/core';
import { api, ApiError } from './api';
import { accessToken } from './auth';
import { config } from './config';
import { shrinkHelpPhoto } from './photo';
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

export interface HelpWatch {
  alerts: HelpAlertRow[];
  /** Help photos you may see now: while an alert is on, and a while after it. */
  photos: HelpPhotoShownRow[];
}

const NOBODY: HelpWatch = { alerts: [], photos: [] };

/** The alerts of people who have you on their list, looked at every `help.updateSeconds`. */
export function useHelpWatch(on: boolean): HelpWatch {
  const [watch, setWatch] = useState<HelpWatch>(NOBODY);
  useEffect(() => {
    if (!on) {
      setWatch(NOBODY);
      return;
    }
    let live = true;
    const look = () =>
      void token()
        .then((t) => api<{ alerts: HelpAlertRow[]; photos?: HelpPhotoShownRow[] }>('help/watch', t))
        .then(
          (r) => live && setWatch({ alerts: r.alerts, photos: r.photos ?? [] }),
          () => {},
        );
    look();
    const id = setInterval(look, cfg.updateSeconds * 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [on]);
  return watch;
}

/** Your help photo's times; null when there is none. */
export async function loadHelpPhoto(): Promise<HelpPhotoRow | null> {
  return (await api<{ photo: HelpPhotoRow | null }>('help/photo', await token())).photo;
}

/** A selfie for your help list, shrunk to general looks on the device first. */
export async function saveHelpPhoto(file: Blob): Promise<HelpPhotoRow> {
  const shrunk = await shrinkHelpPhoto(file);
  return (
    await api<{ photo: HelpPhotoRow }>('help/photo', {
      ...(await token()),
      body: { image: shrunk.data, mediaType: shrunk.mediaType },
    })
  ).photo;
}

export async function deleteHelpPhoto(): Promise<void> {
  await api('help/photo', { ...(await token()), method: 'DELETE' });
}

/** A help photo as an object URL (your own, or one shown to you); revoke it when done. */
export async function helpPhotoUrl(userId: string): Promise<string> {
  const t = await token();
  let res: Response;
  try {
    res = await fetch(`/api/help/photo/${encodeURIComponent(userId)}`, {
      headers: t.token ? { authorization: `Bearer ${t.token}` } : {},
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? 'not_found' : 'server_error');
  return URL.createObjectURL(await res.blob());
}
