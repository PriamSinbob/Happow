import { useState } from 'react';
import { formatOpeningHours } from '@happow/core';
import { config } from '../config';
import { addDeal, dealWhen, myDeals, removeDeal, type Deal } from '../deals';
import { errorText } from '../errors';
import { formatTime } from '../format';
import { useI18n } from '../i18n';
import { HoursEditor, newHoursRow, rowsToWeek, type HoursRow } from './HoursEditor';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

/**
 * A place's deals at the chosen time (PLAN.md step 7): those on then with their end, the others
 * with their next start ahead ("Thu 17–19"). Never a pin.
 */
export function DealLines({
  deals,
  at,
  timeZone,
}: {
  deals: readonly Deal[];
  at: Date;
  timeZone: string;
}) {
  const { t, lang } = useI18n();
  const mine = myDeals();
  const [gone, setGone] = useState<number[]>([]);
  const day = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone });
  const rows = deals
    .filter((d) => !gone.includes(d.id))
    .map((d) => ({ d, when: dealWhen(d, at, timeZone) }))
    .filter((x) => x.when)
    // What is on first, then by the next start.
    .sort((a, b) =>
      a.when!.on !== b.when!.on
        ? a.when!.on
          ? -1
          : 1
        : (a.when!.on ? 0 : a.when!.start.getTime()) - (b.when!.on ? 0 : b.when!.start.getTime()),
    );
  if (!rows.length) return null;
  return (
    <ul className="deals" aria-label={t('deals.title')}>
      {rows.map(({ d, when }) => (
        <li key={d.id} className={`deal${when!.on ? ' is-on' : ''}`}>
          <Icon name="wallet" size={14} />
          <span className="deal__label">{d.label}</span>
          <span className="deal__when">
            {when!.on
              ? when!.until
                ? t('place.until', { time: formatTime(when!.until.toISOString(), timeZone, lang) })
                : t('place.allDay')
              : `${day.format(when!.start)} ${formatTime(when!.start.toISOString(), timeZone, lang)}–${formatTime(when!.end.toISOString(), timeZone, lang)}`}
          </span>
          {mine.includes(d.id) && (
            <button
              type="button"
              className="icon-btn"
              aria-label={t('deals.remove', { label: d.label })}
              onClick={() =>
                void removeDeal(d.id).then(
                  () => setGone((g) => [...g, d.id]),
                  () => {},
                )
              }
            >
              <Icon name="trash" size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Adding a deal to a place: a label and its weekly hours. */
export function AddDealSheet({ placeId, onClose }: { placeId: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [label, setLabel] = useState('');
  const [rows, setRows] = useState<HoursRow[]>([newHoursRow()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const week = rowsToWeek(rows);
  const ok = label.trim().length > 0 && week !== null;
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await addDeal(placeId, label.trim(), formatOpeningHours(week!));
      onClose();
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  return (
    <Sheet title={t('deals.add')} onClose={onClose}>
      <label className="field">
        <span className="field__label">{t('deals.label')}</span>
        <input
          value={label}
          maxLength={config.app.deals.labelMaxChars}
          placeholder={t('deals.labelHint')}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <div className="field">
        <span className="field__label">{t('deals.hours')}</span>
        <HoursEditor rows={rows} onChange={setRows} />
      </div>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="account-card__actions">
        <button type="button" className="btn btn--primary" disabled={!ok || busy} onClick={save}>
          {t('deals.save')}
        </button>
      </div>
    </Sheet>
  );
}
