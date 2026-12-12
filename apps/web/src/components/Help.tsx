import { useEffect, useState } from 'react';
import type {
  HelpAlertRow,
  HelpPersonRow,
  HelpPhotoRow,
  HelpPhotoShownRow,
  LatLng,
} from '@happow/core';
import { config, region } from '../config';
import { loadContacts, type Contact } from '../contacts';
import { errorText } from '../errors';
import { formatTime } from '../format';
import { storage } from '../storage';
import {
  deleteHelpPhoto,
  endHelp,
  helpPhotoUrl,
  loadHelpPeople,
  loadHelpPhoto,
  saveHelpPeople,
  saveHelpPhoto,
  startHelp,
} from '../help';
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

/**
 * Settings: one selfie for the help list (owner decision, Dec 11 2026), so they can recognise you
 * by today's look. General looks only, shrunk small on the device; seen by the list only while
 * your alert is on and `help.photo.afterEndHours` after it; deleted `help.photo.keepHours` after
 * it was taken.
 */
export function HelpPhoto() {
  const { t, lang } = useI18n();
  const [photo, setPhoto] = useState<HelpPhotoRow | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadHelpPhoto().then(
      (p) => live && setPhoto(p),
      () => live && setPhoto(null),
    );
    return () => {
      live = false;
    };
  }, []);
  // Your own photo, shown small: read again whenever a new one is taken.
  useEffect(() => {
    if (!photo) return setUrl(null);
    let live = true;
    let made: string | null = null;
    void helpPhotoUrl('me').then(
      (u) => {
        made = u;
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      },
      () => {},
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [photo]);
  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setPhoto(await saveHelpPhoto(file));
    } catch (err) {
      setError(errorText(t, err, lang));
    }
    setBusy(false);
  };
  const remove = async () => {
    setError(null);
    try {
      await deleteHelpPhoto();
      setPhoto(null);
    } catch (err) {
      setError(errorText(t, err, lang));
    }
  };
  const p = cfg.photo;
  return (
    <div className="help-photo">
      <p className="muted">
        {t('help.photo.hint', { after: String(p.afterEndHours), keep: String(p.keepHours) })}
      </p>
      {photo && (
        <div className="help-photo__mine">
          {url && <img className="help-photo__img" src={url} alt={t('help.photo.title')} />}
          <p className="muted">
            {t('help.photo.taken', {
              time: formatTime(photo.takenAt, region.timezone, lang),
              until: formatTime(photo.keptUntil, region.timezone, lang),
            })}
          </p>
        </div>
      )}
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="help-photo__actions">
        <label className={`btn${photo ? '' : ' btn--primary'}`} aria-disabled={busy}>
          <Icon name="camera" size={18} />
          {t(photo ? 'help.photo.retake' : 'help.photo.take')}
          {/* The front camera on phones: today's look, not an old picture. */}
          <input
            type="file"
            accept="image/*"
            capture="user"
            hidden
            disabled={busy}
            onChange={(e) => {
              void take(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {photo && (
          <button type="button" className="btn" onClick={() => void remove()}>
            {t('help.photo.delete')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Someone's help photo, opened from the watch bar. */
function HelpPhotoSheet({ shown, onClose }: { shown: HelpPhotoShownRow; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    helpPhotoUrl(shown.id).then(
      (u) => {
        made = u;
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [shown.id]);
  const name = shown.name ?? '?';
  return (
    <Sheet title={t('help.photo.of', { name })} onClose={onClose}>
      {url ? (
        <img className="help-photo__big" src={url} alt={t('help.photo.of', { name })} />
      ) : (
        <p className="muted">{failed ? t('event.notFound') : t('event.loading')}</p>
      )}
      <p className="muted">
        {t('help.photo.takenAt', { time: formatTime(shown.takenAt, region.timezone, lang) })}
      </p>
    </Sheet>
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

const HIDDEN = 'helpPhotoHidden';

/** The ended alerts' photo rows this device hid. */
function readHidden(): string[] {
  try {
    const v: unknown = JSON.parse(storage.get(HIDDEN) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Someone on whose list you are asked for help: who, since when, and where on the map. */
export function HelpWatchBar({
  alerts,
  photos = [],
  onShow,
}: {
  alerts: readonly HelpAlertRow[];
  /** Help photos you may see: with an alert, and a while after it ended. */
  photos?: readonly HelpPhotoShownRow[];
  onShow: (at: LatLng) => void;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<HelpPhotoShownRow | null>(null);
  const [hidden, setHidden] = useState<string[]>(() => readHidden());
  const photoOf = (id: string) => photos.find((p) => p.id === id);
  // After "I'm safe" (or the end), the photo stays a while: a quiet row of its own, which this
  // device may hide. An alert that is on can't be hidden.
  const after = photos.filter((p) => !alerts.some((a) => a.id === p.id) && !hidden.includes(p.id));
  const hide = (id: string) => {
    // Only ids still shown are kept, so the list never grows past the photos there are.
    const next = [...hidden.filter((h) => photos.some((p) => p.id === h)), id];
    storage.set(HIDDEN, JSON.stringify(next));
    setHidden(next);
  };
  if (!alerts.length && !after.length) return null;
  const photoButton = (p: HelpPhotoShownRow | undefined) =>
    p && (
      <button type="button" className="btn" onClick={() => setOpen(p)}>
        {t('help.photo.show')}
      </button>
    );
  return (
    <div
      className={`help-bar help-bar--watch${alerts.length ? '' : ' help-bar--after'}`}
      role="alert"
    >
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
          {photoButton(photoOf(a.id))}
        </div>
      ))}
      {after.map((p) => (
        <div key={p.id} className="help-bar__row">
          <span>
            {t('help.photo.after', {
              name: p.name ?? '?',
              time: formatTime(p.until, region.timezone, lang),
            })}
          </span>
          {photoButton(p)}
          <button
            type="button"
            className="icon-btn"
            aria-label={t('help.photo.hide')}
            onClick={() => hide(p.id)}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      {open && <HelpPhotoSheet shown={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
