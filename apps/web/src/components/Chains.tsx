import { useState } from 'react';
import {
  distanceM,
  localDay,
  walkingMinutes,
  type ChainRow,
  type LatLng,
  type MyPlace,
} from '@happow/core';
import {
  markVisited,
  nextStop,
  removeChain,
  saveChain,
  stopKey,
  stopOpen,
  useChainsFor,
  useVisited,
} from '../chains';
import { setAttendance } from '../attendance';
import { config, region } from '../config';
import { errorText } from '../errors';
import { formatTime } from '../format';
import { useI18n } from '../i18n';
import type { MyEvent } from '../organiser';
import { plans } from '../plans';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

/** The chains an event is a stop of, as chips on its card: a tap isolates one on the map. */
export function ChainChips({
  eventId,
  onChain,
}: {
  eventId: string;
  onChain: (id: number) => void;
}) {
  const { t } = useI18n();
  const chains = useChainsFor(eventId, true);
  if (!chains.length) return null;
  return (
    <div className="chain-chips">
      {chains.map((c) => (
        <button
          key={c.id}
          type="button"
          className="performer-chip"
          aria-label={t('chains.show', { name: c.name })}
          onClick={() => onChain(c.id)}
        >
          <Icon name="link" size={14} /> {c.name} · {c.stops}
        </button>
      ))}
    </div>
  );
}

/**
 * A chain isolated on the map (PLAN.md step 10): its stops in order with the ones visited ticked,
 * the next open stop with its walk and "I'm here", and the rest of the evening into the queue.
 */
export function ChainPanel({
  chain,
  now,
  timeZone,
  from,
  onOpenEvent,
  onQueue,
  onClose,
}: {
  chain: ChainRow;
  now: Date;
  timeZone: string;
  /** Where the person is, for the walk to the next stop; null when unknown. */
  from: LatLng | null;
  onOpenEvent: (id: string) => void;
  /** The evening queue of a day ("2026-12-10"); absent while the queue is off. */
  onQueue?: (day: string) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const seen = useVisited();
  const next = nextStop(chain, seen, now, timeZone);
  const done = chain.stops.filter((s) => seen.includes(stopKey(s))).length;
  const walk =
    next && from ? walkingMinutes(distanceM(from, next), config.app.walkingSpeedMPerMin) : null;
  const rest = chain.stops.filter(
    (s) => s.type === 'event' && !seen.includes(stopKey(s)) && stopOpen(s, now, timeZone),
  );
  const toQueue = () => {
    for (const s of rest) if (!plans.isSaved(s.id)) plans.toggle(s.id);
    const first = rest[0];
    if (first && first.type === 'event')
      onQueue?.(localDay(new Date(Math.max(Date.parse(first.startAt), now.getTime())), timeZone));
  };
  return (
    <section className="chain-panel" aria-labelledby="chain-name">
      <header className="chain-panel__head">
        <Icon name="link" size={16} />
        <h2 id="chain-name">{chain.name}</h2>
        <span className="chain-panel__count">
          {t('chains.progress', { done: String(done), all: String(chain.stops.length) })}
        </span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('event.close')}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <ol className="chain-panel__stops">
        {chain.stops.map((s) => {
          const visited = seen.includes(stopKey(s));
          return (
            <li
              key={stopKey(s)}
              className={`chain-stop${visited ? ' is-visited' : ''}${s === next ? ' is-next' : ''}`}
            >
              <span className="chain-stop__mark" aria-hidden>
                {visited ? <Icon name="check" size={12} /> : null}
              </span>
              {s.type === 'event' ? (
                <button type="button" className="link-btn" onClick={() => onOpenEvent(s.id)}>
                  {formatTime(s.startAt, timeZone, lang)} {s.title}
                </button>
              ) : (
                <span>{s.title}</span>
              )}
            </li>
          );
        })}
      </ol>
      {next ? (
        <div className="chain-panel__next">
          <span>
            {t('chains.next', { title: next.title })}
            {walk !== null && ` · ${t('event.walk', { minutes: walk })}`}
          </span>
          <div className="event-card__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                markVisited(stopKey(next));
                // At an event the same tap tells the event, as on its card.
                if (next.type === 'event')
                  void setAttendance(next.id, 'here', true).catch(() => {});
              }}
            >
              {t('presence.imHere')}
            </button>
            {onQueue && rest.length > 0 && (
              <button type="button" className="btn" onClick={toQueue}>
                {t('chains.toQueue')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="muted">
          {t(done === chain.stops.length ? 'chains.finished' : 'chains.nothingOpen')}
        </p>
      )}
    </section>
  );
}

/** Making or changing a chain from your own events and places, in the order they are picked. */
export function ChainSheet({
  chain,
  events,
  places,
  onSaved,
  onClose,
}: {
  /** The chain being changed; absent for a new one. */
  chain?: ChainRow;
  events: readonly MyEvent[];
  places: readonly MyPlace[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [name, setName] = useState(chain?.name ?? '');
  const [picked, setPicked] = useState<string[]>(chain?.stops.map((s) => stopKey(s)) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const max = config.app.chains.maxStops;
  const toggle = (key: string) =>
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key].slice(0, max)));
  const ok = name.trim().length > 0 && picked.length >= 2;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveChain({
        id: chain?.id,
        name: name.trim(),
        stops: picked.map((k) => {
          const [type, ...rest] = k.split(':');
          const id = rest.join(':');
          return type === 'event' ? { eventId: id } : { placeId: id };
        }),
      });
      onSaved();
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!chain) return;
    setBusy(true);
    try {
      await removeChain(chain.id);
      onSaved();
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  const order = (key: string) => {
    const i = picked.indexOf(key);
    return i < 0 ? null : i + 1;
  };
  const row = (key: string, title: string, meta: string) => (
    <li key={key}>
      <button
        type="button"
        className={`chain-pick${order(key) ? ' is-picked' : ''}`}
        aria-pressed={!!order(key)}
        onClick={() => toggle(key)}
      >
        <span className="chain-pick__n" aria-hidden>
          {order(key) ?? ''}
        </span>
        <span className="my-events__title">{title}</span>
        <span className="my-events__meta">{meta}</span>
      </button>
    </li>
  );
  return (
    <Sheet title={t(chain ? 'chains.edit' : 'chains.new')} onClose={onClose}>
      <label className="field">
        <span className="field__label">{t('chains.name')}</span>
        <input
          value={name}
          maxLength={config.app.chains.nameMaxChars}
          placeholder={t('chains.nameHint')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p className="muted">{t('chains.pickHint', { max: String(max) })}</p>
      <ul className="my-events">
        {events.map((e) =>
          row(`event:${e.id}`, e.title, formatTime(e.startAt, region.timezone, lang)),
        )}
        {places.map((p) => row(`place:${p.id}`, p.name, p.address ?? ''))}
      </ul>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="account-card__actions">
        <button type="button" className="btn btn--primary" disabled={!ok || busy} onClick={save}>
          {t('chains.save')}
        </button>
        {chain && (
          <button type="button" className="btn" disabled={busy} onClick={remove}>
            {t('chains.remove')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
