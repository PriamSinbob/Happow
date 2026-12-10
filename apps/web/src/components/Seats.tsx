import { useState } from 'react';
import type { NearbyEvent } from '@happow/core';
import { config } from '../config';
import { errorText } from '../errors';
import { formatPrice } from '../format';
import { useI18n } from '../i18n';
import { setSeats, useSeatsOf } from '../seats';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

/** "3 · 40 zł" with a ticket on a row: seats left tonight and the door price. */
export function SeatsBadge({ ev, now }: { ev: NearbyEvent; now: Date }) {
  const { t, lang } = useI18n();
  const s = useSeatsOf(ev, now);
  if (!s) return null;
  const price = s.doorPrice !== null ? formatPrice(s.doorPrice, s.currency, lang) : null;
  return (
    <span
      className="badge badge--seats"
      role="img"
      aria-label={t('seats.left', { count: s.seats, price: price ?? '' })}
    >
      <Icon name="ticket" size={12} /> {s.seats}
      {price && ` · ${price}`}
    </span>
  );
}

/** On the card: the seats left tonight in words. */
export function SeatsLine({ ev, now }: { ev: NearbyEvent; now: Date }) {
  const { t, lang } = useI18n();
  const s = useSeatsOf(ev, now);
  if (!s) return null;
  return (
    <p className="seats-line">
      <Icon name="ticket" size={16} />
      {s.doorPrice !== null
        ? t('seats.leftDoor', {
            count: s.seats,
            price: formatPrice(s.doorPrice, s.currency, lang),
          })
        : t('seats.leftOnly', { count: s.seats })}
    </p>
  );
}

/** The organiser releases seats for tonight with a door price; 0 takes them back. */
export function SeatsSheet({
  ev,
  now,
  onClose,
}: {
  ev: NearbyEvent;
  now: Date;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const current = useSeatsOf(ev, now);
  const [seats, setCount] = useState(String(current?.seats ?? ''));
  const [price, setPrice] = useState(current?.doorPrice != null ? String(current.doorPrice) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(seats);
  const p = price.trim() === '' ? null : Number(price.replace(',', '.'));
  const ok =
    seats.trim() !== '' &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= config.app.lastSeats.maxSeats &&
    (p === null || (Number.isFinite(p) && p >= 0));
  const save = async (count: number) => {
    setBusy(true);
    setError(null);
    try {
      await setSeats(ev.id, count, p);
      onClose();
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  return (
    <Sheet title={t('seats.title')} onClose={onClose}>
      <p className="muted">{t('seats.hint')}</p>
      <label className="field">
        <span className="field__label">{t('seats.count')}</span>
        <input
          inputMode="numeric"
          value={seats}
          onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      <label className="field">
        <span className="field__label">{t('seats.price')}</span>
        <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="account-card__actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={!ok || busy}
          onClick={() => void save(n)}
        >
          {t('seats.save')}
        </button>
        {current && (
          <button type="button" className="btn" disabled={busy} onClick={() => void save(0)}>
            {t('seats.end')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
