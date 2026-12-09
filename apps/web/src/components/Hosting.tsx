import { useEffect, useState } from 'react';
import type { LatLng } from '@happow/core';
import { useAccount } from '../account';
import { api } from '../api';
import { accessToken } from '../auth';
import { region } from '../config';
import { loadGroups, type GroupWithEvents } from '../contacts';
import { formatDay, formatTime } from '../format';
import { useI18n } from '../i18n';
import { loadMyEvents, type MyEvent } from '../organiser';
import { Icon } from './Icons';

/** A place the account added or changed (GET /api/me/places). */
export interface MyPlace {
  id: string;
  name: string;
  kind: string;
  address: string | null;
  lat: number;
  lng: number;
  added: boolean;
  action: string;
  at: string;
}

async function loadMyPlaces(): Promise<MyPlace[]> {
  const { places } = await api<{ places: MyPlace[] }>('me/places', {
    token: await accessToken(),
  });
  return places;
}

/**
 * The hosting face: adding first, then your events, the guests of your private events, your
 * places and your groups. The finding face (map, list, time line) is one tap away on the same
 * switch. An empty part says "nothing here yet" with Add.
 */
export function HostingFace({
  onAdd,
  onOpenEvent,
  onShowPlace,
  onSignIn,
}: {
  onAdd: (what: 'event' | 'place') => void;
  onOpenEvent: (id: string) => void;
  onShowPlace: (point: LatLng) => void;
  onSignIn: () => void;
}) {
  const { t, lang } = useI18n();
  const { member } = useAccount();
  const [events, setEvents] = useState<MyEvent[] | null>(null);
  const [places, setPlaces] = useState<MyPlace[] | null>(null);
  const [groups, setGroups] = useState<GroupWithEvents[] | null>(null);

  useEffect(() => {
    if (!member) return;
    let live = true;
    const keep =
      <T,>(set: (v: T) => void, empty: T) =>
      (p: Promise<T>) =>
        p.then(
          (v) => live && set(v),
          () => live && set(empty),
        );
    void keep(setEvents, [] as MyEvent[])(loadMyEvents());
    void keep(setPlaces, [] as MyPlace[])(loadMyPlaces());
    void keep(setGroups, [] as GroupWithEvents[])(loadGroups());
    return () => {
      live = false;
    };
  }, [member]);

  const when = (iso: string) =>
    `${formatDay(iso, region.timezone, lang)} · ${formatTime(iso, region.timezone, lang)}`;
  const upcoming = (events ?? []).filter(
    (e) => (e.role === 'owner' || e.role === 'organiser') && new Date(e.endAt) > new Date(),
  );
  const guests = upcoming.filter((e) => e.visibility === 'private' && e.guests);
  const own = (groups ?? []).filter((g) => g.own);

  const empty = (what: 'event' | 'place') => (
    <div className="hosting__empty">
      <p className="muted">{t('hosting.empty')}</p>
      <button type="button" className="btn btn--inline" onClick={() => onAdd(what)}>
        <Icon name="plus" size={16} />
        {t(what === 'event' ? 'addChoice.event' : 'addChoice.place')}
      </button>
    </div>
  );

  return (
    <div className="hosting">
      <h2 className="hosting__title">{t('hosting.title')}</h2>
      <div className="hosting__add">
        <button type="button" className="btn btn--primary" onClick={() => onAdd('event')}>
          <Icon name="plus" size={18} />
          {t('addChoice.event')}
        </button>
        <button type="button" className="btn" onClick={() => onAdd('place')}>
          <Icon name="plus" size={18} />
          {t('addChoice.place')}
        </button>
      </div>

      {!member ? (
        <div className="hosting__empty">
          <p className="muted">{t('hosting.signIn')}</p>
          <button type="button" className="btn btn--inline" onClick={onSignIn}>
            {t('account.signIn')}
          </button>
        </div>
      ) : (
        <>
          <section className="hosting__part" aria-labelledby="hosting-events">
            <h3 id="hosting-events" className="contrib__title">
              {t('yours.title')}
            </h3>
            {events === null ? (
              <p className="muted">{t('account.loading')}</p>
            ) : upcoming.length ? (
              <ul className="my-events">
                {upcoming.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className="my-events__row my-events__open"
                      onClick={() => onOpenEvent(e.id)}
                    >
                      <span className="my-events__title">
                        {e.visibility === 'private' && <Icon name="lock" size={13} />} {e.title}
                      </span>
                      <span className="my-events__meta">{when(e.startAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              empty('event')
            )}
          </section>

          {guests.length > 0 && (
            <section className="hosting__part" aria-labelledby="hosting-guests">
              <h3 id="hosting-guests" className="contrib__title">
                {t('hosting.guests')}
              </h3>
              <ul className="my-events">
                {guests.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className="my-events__row my-events__open"
                      onClick={() => onOpenEvent(e.id)}
                    >
                      <span className="my-events__title">{e.title}</span>
                      <span className="my-events__meta">
                        {t('yours.guests', {
                          accepted: e.guests!.accepted,
                          pending: e.guests!.pending,
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="hosting__part" aria-labelledby="hosting-places">
            <h3 id="hosting-places" className="contrib__title">
              {t('hosting.places')}
            </h3>
            {places === null ? (
              <p className="muted">{t('account.loading')}</p>
            ) : places.length ? (
              <ul className="my-events">
                {places.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="my-events__row my-events__open"
                      onClick={() => onShowPlace({ lat: p.lat, lng: p.lng })}
                    >
                      <span className="my-events__title">{p.name}</span>
                      <span className="my-events__meta">{p.address ?? ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              empty('place')
            )}
          </section>

          <section className="hosting__part" aria-labelledby="hosting-groups">
            <h3 id="hosting-groups" className="contrib__title">
              {t('groups.title')}
            </h3>
            {groups === null ? (
              <p className="muted">{t('account.loading')}</p>
            ) : own.length ? (
              <ul className="my-events">
                {own.map((g) => (
                  <li key={g.id}>
                    <div className="my-events__row">
                      <span className="my-events__title">
                        <Icon name="users" size={13} /> {g.name}
                      </span>
                      <span className="my-events__meta">
                        {t('groups.members', { count: g.members })}
                        {g.events.length
                          ? ` · ${t('hosting.groupEvents', { count: g.events.length })}`
                          : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t('hosting.noGroups')}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/**
 * The finding face in a place with nothing listed: the map says so and offers to add the first
 * event, over the time line.
 */
export function EmptyArea({ bottom, onAdd }: { bottom: number; onAdd: () => void }) {
  const { t } = useI18n();
  return (
    <div className="empty-area" role="status" style={{ bottom: bottom + 12 }}>
      <span>{t('hosting.emptyArea')}</span>
      <button type="button" className="btn btn--primary btn--inline" onClick={onAdd}>
        <Icon name="plus" size={16} />
        {t('hosting.addFirst')}
      </button>
    </div>
  );
}
