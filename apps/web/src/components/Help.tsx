import { useEffect, useState } from 'react';
import type { HelpAlertRow, HelpPersonRow, LatLng } from '@happow/core';
import { config, region } from '../config';
import { loadContacts, type Contact } from '../contacts';
import { errorText } from '../errors';
import { formatTime } from '../format';
import { endHelp, loadHelpPeople, saveHelpPeople, startHelp } from '../help';
import { useI18n } from '../i18n';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

const { help: cfg } = config.app;

/**
 * Settings: the help list (PLAN.md step 12), up to `help.maxPeople` contacts who have you too.
 * Only they are alerted, and only when you press the help button.
 */
export function HelpPeople({ onChange }: { onChange?: (people: HelpPersonRow[]) => void }) {
  const { t, lang } = useI18n();
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadContacts(), loadHelpPeople()]).then(
      ([book, people]) => {
        if (!live) return;
        setContacts(book.contacts.filter((c) => c.mutual && !c.blocked));
        setPicked(people.map((p) => p.id));
      },
      () => live && setContacts([]),
    );
    return () => {
      live = false;
    };
  }, []);
  const toggle = (id: string) => {
    setSaved(false);
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : p.length < cfg.maxPeople ? [...p, id] : p,
    );
  };
  const save = async () => {
    setError(null);
    try {
      const people = await saveHelpPeople(picked);
      setPicked(people.map((p) => p.id));
      setSaved(true);
      onChange?.(people);
    } catch (err) {
      setError(errorText(t, err, lang));
    }
  };
  return (
    <div className="help-people">
      <p className="muted">{t('help.peopleHint', { max: String(cfg.maxPeople) })}</p>
      {contacts === null ? (
        <p className="muted">{t('account.loading')}</p>
      ) : contacts.length === 0 ? (
        <p className="muted">{t('help.noContacts')}</p>
      ) : (
        <ul className="my-events">
          {contacts.map((c) => (
            <li key={c.id}>
              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  disabled={!picked.includes(c.id) && picked.length >= cfg.maxPeople}
                  onChange={() => toggle(c.id)}
                />
                <span>{c.name ?? '—'}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      {!saved && (
        <button type="button" className="btn btn--primary" onClick={() => void save()}>
          {t('help.savePeople')}
        </button>
      )}
    </div>
  );
}

/** The help button on the map: first the emergency number, then the alert to your list. */
export function HelpButton({
  people,
  at,
  bottom,
}: {
  people: number;
  at: LatLng | null;
  bottom: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="help-fab"
        style={{ bottom: bottom + 12 }}
        aria-label={t('help.button')}
        onClick={() => setOpen(true)}
      >
        <Icon name="shield" size={20} />
      </button>
      {open && <HelpSheet people={people} at={at} onClose={() => setOpen(false)} />}
    </>
  );
}

function HelpSheet({
  people,
  at,
  onClose,
}: {
  people: number;
  at: LatLng | null;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await startHelp(at);
      onClose();
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  return (
    <Sheet title={t('help.title')} onClose={onClose}>
      <a className="btn btn--primary help-call" href={`tel:${cfg.emergencyNumber}`}>
        {t('help.call', { number: cfg.emergencyNumber })}
      </a>
      <p className="muted">{t('help.alertHint', { minutes: String(cfg.endAfterMinutes) })}</p>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="btn" disabled={busy} onClick={() => void send()}>
        {t('help.send', { count: people })}
      </button>
    </Sheet>
  );
}

/** Your alert is on: until when, and "I'm safe". */
export function HelpActiveBar({ endsAt }: { endsAt: string }) {
  const { t, lang } = useI18n();
  return (
    <div className="help-bar" role="status">
      <span className="help-bar__dot" aria-hidden />
      <span>{t('help.on', { time: formatTime(endsAt, region.timezone, lang) })}</span>
      <button type="button" className="btn btn--primary" onClick={() => void endHelp()}>
        {t('help.safe')}
      </button>
    </div>
  );
}

/** Someone on whose list you are asked for help: who, since when, and where on the map. */
export function HelpWatchBar({
  alerts,
  onShow,
}: {
  alerts: readonly HelpAlertRow[];
  onShow: (at: LatLng) => void;
}) {
  const { t, lang } = useI18n();
  if (!alerts.length) return null;
  return (
    <div className="help-bar help-bar--watch" role="alert">
      {alerts.map((a) => (
        <div key={a.id} className="help-bar__row">
          <span className="help-bar__dot" aria-hidden />
          <span>
            {t('help.asked', {
              name: a.name ?? '?',
              time: formatTime(a.startedAt, region.timezone, lang),
            })}
          </span>
          {a.lat !== null && a.lng !== null ? (
            <button
              type="button"
              className="btn"
              onClick={() => onShow({ lat: a.lat!, lng: a.lng! })}
            >
              {t('help.show')}
            </button>
          ) : (
            <span className="muted">{t('help.noLocation')}</span>
          )}
        </div>
      ))}
    </div>
  );
}
