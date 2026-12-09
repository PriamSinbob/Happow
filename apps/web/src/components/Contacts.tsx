import { useEffect, useState } from 'react';
import { useAccount } from '../account';
import { api } from '../api';
import { accessToken } from '../auth';
import {
  acceptContactLink,
  changeContact,
  contactLinkName,
  contactLinkUrl,
  deleteGroup,
  groupLinkInfo,
  groupLinkUrl,
  joinGroup,
  leaveGroup,
  loadContacts,
  loadGroups,
  newContactLink,
  newGroupLink,
  saveGroup,
  splitEmails,
  type Contact,
  type ContactBook,
  type Group,
  type GroupLinkInfo,
  type GroupWithEvents,
} from '../contacts';
import { formatDay, formatTime } from '../format';
import { region } from '../config';
import { errorText } from '../errors';
import { useI18n } from '../i18n';
import { Icon } from './Icons';
import { NameField, useNameGate } from './NameField';
import { shareLink } from './PrivatePanel';
import { Sheet } from './Sheet';
import { SignInSheet } from './SignIn';

/**
 * Contacts on the account card: the friends' switch, your contact link to share,
 * the people you're connected with, and groups. No address book, no search for people.
 */
export function ContactsSection({
  onOpenEvent,
}: {
  /** Opens one of a group's events. */
  onOpenEvent?: (id: string) => void;
} = {}) {
  const { t, lang } = useI18n();
  const account = useAccount();
  const [book, setBook] = useState<ContactBook | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<Group | 'new' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [joined, setJoined] = useState<GroupWithEvents[]>([]);
  const me = account.me;

  const reload = () => {
    void loadGroups().then(setJoined, () => setJoined([]));
    return loadContacts().then(setBook, () => setBook(null));
  };
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(id);
  }, [toast]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(t, err, lang));
    } finally {
      setBusy(false);
    }
  };

  const shareMine = () =>
    run(async () => {
      // The name field is right above: nothing to share until it is filled in.
      if (!me?.displayName) {
        setError(t('error.name_required'));
        return;
      }
      const token = book?.link ?? (await newContactLink());
      const r = await shareLink(
        contactLinkUrl(token),
        t('contacts.shareText', { name: me.displayName }),
      );
      if (r === 'copied') setToast(t('private.linkCopied'));
      await reload();
    });

  if (!book || !me) return null;
  return (
    <section className="contrib contacts" aria-labelledby="contacts-title">
      <h3 id="contacts-title" className="contrib__title">
        {t('contacts.title')}
      </h3>
      <NameField />
      <label className="check">
        <input
          type="checkbox"
          checked={!!me.friendsVisible}
          disabled={busy}
          onChange={(e) => {
            // Read now: once this handler returns, React puts the box back to the stored value.
            const on = e.target.checked;
            void run(async () => {
              await api('me', {
                token: await accessToken(),
                method: 'PUT',
                body: { friendsVisible: on },
              });
              await account.refresh();
            });
          }}
        />
        <span>
          {t('friends.switch')}
          <span className="field__hint">{t('friends.switchHint')}</span>
        </span>
      </label>
      <div className="account-card__actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void shareMine()}>
          <Icon name="share" size={18} />
          {t('contacts.shareLink')}
        </button>
        {book.link && (
          <button
            type="button"
            className="inline-link"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await newContactLink();
                await reload();
                setToast(t('contacts.newLinkDone'));
              })
            }
          >
            {t('contacts.newLink')}
          </button>
        )}
      </div>

      {book.contacts.length > 0 ? (
        <ul className="my-events">
          {book.contacts.map((c) => (
            <ContactRow
              key={c.id}
              c={c}
              busy={busy}
              onAction={(action) =>
                void run(async () => {
                  await changeContact(c.id, action);
                  await reload();
                })
              }
            />
          ))}
        </ul>
      ) : (
        <p className="muted">{t('contacts.empty')}</p>
      )}

      <h3 className="contrib__title">{t('groups.title')}</h3>
      {book.groups.length > 0 && (
        <ul className="my-events">
          {book.groups.map((g) => (
            <li key={g.id}>
              <div className="my-events__row">
                <span className="my-events__title">{g.name}</span>
                <span className="my-events__meta">
                  {t('groups.members', { count: g.members + (g.emails?.length ?? 0) })}
                  {g.tags?.length ? ` · ${g.tags.join(', ')}` : ''}
                </span>
              </div>
              <button
                type="button"
                className="inline-link my-events__again"
                onClick={() => setGroup(g)}
              >
                {t('groups.edit')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="inline-link" onClick={() => setGroup('new')}>
        <Icon name="plus" size={16} /> {t('groups.new')}
      </button>
      <GroupEvents groups={joined} onOpenEvent={onOpenEvent} onLeft={() => void reload()} />

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {toast && (
        <p className="muted" role="status">
          {toast}
        </p>
      )}
      {group && (
        <GroupSheet
          group={group === 'new' ? null : group}
          contacts={book.contacts.filter((c) => !c.blocked)}
          onClose={() => setGroup(null)}
          onSaved={() => void reload()}
        />
      )}
    </section>
  );
}

function ContactRow({
  c,
  busy,
  onAction,
}: {
  c: Contact;
  busy: boolean;
  onAction: (a: 'remove' | 'block' | 'unblock') => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="my-events__row">
        <span className="my-events__title">{c.name ?? '—'}</span>
        <span className={`my-events__meta${c.blocked ? ' is-warn' : ''}`}>
          {c.blocked ? t('contacts.blocked') : c.mutual ? '' : t('contacts.oneSided')}
        </span>
      </div>
      {open ? (
        <span className="guests__actions">
          {c.blocked ? (
            <button
              type="button"
              className="inline-link"
              disabled={busy}
              onClick={() => onAction('unblock')}
            >
              {t('contacts.unblock')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="inline-link"
                disabled={busy}
                onClick={() => onAction('remove')}
              >
                {t('contacts.remove')}
              </button>
              <button
                type="button"
                className="inline-link danger-link"
                disabled={busy}
                onClick={() => onAction('block')}
              >
                {t('contacts.block')}
              </button>
            </>
          )}
        </span>
      ) : (
        <button
          type="button"
          className="inline-link my-events__again"
          onClick={() => setOpen(true)}
        >
          {t('contacts.manage')}
        </button>
      )}
    </li>
  );
}

function GroupSheet({
  group,
  contacts,
  onClose,
  onSaved,
}: {
  group: Group | null;
  contacts: Contact[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useI18n();
  const [name, setName] = useState(group?.name ?? '');
  const [members, setMembers] = useState<Set<string>>(
    () =>
      new Set(group ? contacts.filter((c) => c.groups.includes(group.id)).map((c) => c.id) : []),
  );
  const [tags, setTags] = useState((group?.tags ?? []).join(', '));
  const [emails, setEmails] = useState((group?.emails ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The live join link: a link made here is kept, so sharing it again does not retire it.
  const [link, setLink] = useState(group?.link ?? null);
  const run = async (fn: () => Promise<void>, close = true) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onSaved();
      if (close) onClose();
      else setBusy(false);
    } catch (err) {
      setError(errorText(t, err, lang));
      setBusy(false);
    }
  };
  const addresses = splitEmails(emails);
  const shareJoin = (id: number, fresh: boolean) =>
    run(async () => {
      const token = (!fresh && link) || (await newGroupLink(id));
      setLink(token);
      const r = await shareLink(groupLinkUrl(token), t('groups.shareText', { name: name.trim() }));
      if (r === 'copied') setNote(t('private.linkCopied'));
    }, false);
  return (
    <Sheet title={group ? group.name : t('groups.new')} onClose={onClose}>
      <label className="field">
        <span className="field__label">{t('groups.name')}</span>
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="choices">
        {contacts.map((c) => (
          <label key={c.id} className="choice">
            <input
              type="checkbox"
              checked={members.has(c.id)}
              onChange={() =>
                setMembers((s) => {
                  const n = new Set(s);
                  if (n.has(c.id)) n.delete(c.id);
                  else n.add(c.id);
                  return n;
                })
              }
            />
            <span>{c.name ?? '—'}</span>
          </label>
        ))}
      </div>
      {!contacts.length && <p className="muted">{t('contacts.empty')}</p>}
      <label className="field">
        <span className="field__label">{t('groups.emails')}</span>
        <textarea
          rows={3}
          value={emails}
          placeholder={t('groups.emailsHint')}
          onChange={(e) => setEmails(e.target.value)}
        />
        <span className="field__hint">{t('groups.emailsCount', { count: addresses.length })}</span>
      </label>
      <label className="field">
        <span className="field__label">{t('groups.tags')}</span>
        <input
          value={tags}
          maxLength={200}
          placeholder={t('groups.tagsHint')}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      {group && (
        <div className="account-card__actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void shareJoin(group.id, false)}
          >
            <Icon name="share" size={18} />
            {t('groups.shareLink')}
          </button>
          {link && (
            <button
              type="button"
              className="inline-link"
              disabled={busy}
              onClick={() => void shareJoin(group.id, true)}
            >
              {t('contacts.newLink')}
            </button>
          )}
        </div>
      )}
      {group && <p className="field__hint">{t('groups.linkHint')}</p>}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="account-sheet__foot">
        {group && (
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={() => void run(() => deleteGroup(group.id))}
          >
            <Icon name="trash" size={18} />
            {t('groups.delete')}
          </button>
        )}
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy || !name.trim()}
          onClick={() =>
            void run(async () => {
              await saveGroup({
                ...(group && { id: group.id }),
                name: name.trim(),
                members: [...members],
                tags: tags
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 10),
                emails: addresses,
              });
            })
          }
        >
          {t('groups.save')}
        </button>
      </div>
    </Sheet>
  );
}

/**
 * Someone's contact link (/c/<token>): whose it is, then "Add" after signing in. Both of
 * you become contacts; nothing else is shared.
 */
export function ContactLinkSheet({ token, onClose }: { token: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const account = useAccount();
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);

  useEffect(() => {
    contactLinkName(token).then(setName, () => setName(null));
  }, [token]);

  // Adding someone shows them your name: asked for here, with Add.
  const myName = useNameGate();

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await myName.ensure();
      await acceptContactLink(token);
      setDone(true);
    } catch (err) {
      if (!myName.asksForName(err)) setError(errorText(t, err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('contacts.linkTitle')} onClose={onClose}>
      {name === undefined ? (
        <p className="muted">{t('account.loading')}</p>
      ) : name === null ? (
        <p className="account-sheet__lead">{t('contacts.linkGone')}</p>
      ) : done ? (
        <p className="account-sheet__lead">{t('contacts.added', { name })}</p>
      ) : (
        <p className="account-sheet__lead">{t('contacts.linkLead', { name })}</p>
      )}
      {name && !done && myName.field}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="account-sheet__foot">
        <button type="button" className="btn" onClick={onClose}>
          {done || !name ? t('common.close') : t('common.cancel')}
        </button>
        {name && !done && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !myName.ready}
            onClick={() => (account.member ? void add() : setSignIn(true))}
          >
            {account.member ? t('contacts.add') : t('private.signInToAccept')}
          </button>
        )}
      </div>
      {signIn && (
        <SignInSheet
          onClose={() => setSignIn(false)}
          onSignedIn={() => {
            setSignIn(false);
            void add();
          }}
          onPending={() => {
            setSignIn(false);
            void add();
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * The groups you are in (and your own), each with its upcoming events you can see, soonest
 * first: one list of the group's parties, to see what is on and when.
 */
function GroupEvents({
  groups,
  onOpenEvent,
  onLeft,
}: {
  groups: GroupWithEvents[];
  onOpenEvent?: (id: string) => void;
  onLeft: () => void;
}) {
  const { t, lang } = useI18n();
  const shown = groups.filter((g) => !g.own || g.events.length > 0);
  if (!shown.length) return null;
  return (
    <div className="group-events">
      {shown.map((g) => (
        <section key={g.id} className="group-events__group">
          <h4 className="group-events__name">
            <Icon name="users" size={14} /> {g.name}
            {!g.own && g.ownerName && <span className="muted"> · {g.ownerName}</span>}
          </h4>
          {g.events.length ? (
            <ul className="my-events">
              {g.events.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    className="my-events__row link-btn"
                    onClick={() => onOpenEvent?.(e.id)}
                  >
                    <span className="my-events__title">{e.title}</span>
                    <span className="my-events__meta">
                      {formatDay(e.start_at, region.timezone, lang)} ·{' '}
                      {formatTime(e.start_at, region.timezone, lang)}
                      {e.venue_name ? ` · ${e.venue_name}` : ''}
                      {e.answer === 'accepted' ? ' · ✓' : e.answer === 'maybe' ? ' · ?' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('groups.noEvents')}</p>
          )}
          {!g.own && (
            <button
              type="button"
              className="inline-link"
              onClick={() => void leaveGroup(g.id).then(onLeft, () => {})}
            >
              {t('groups.leave')}
            </button>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * A group's join link (/g/<token>): the group and who runs it, then "Join" after signing in.
 * Joining is agreeing to be added: you become the owner's contact and are invited to the
 * group's upcoming events.
 */
export function GroupJoinSheet({ token, onClose }: { token: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const account = useAccount();
  const [info, setInfo] = useState<GroupLinkInfo | null | undefined>(undefined);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const myName = useNameGate();

  useEffect(() => {
    groupLinkInfo(token).then(setInfo, () => setInfo(null));
  }, [token]);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await myName.ensure();
      await joinGroup(token);
      setDone(true);
    } catch (err) {
      if (!myName.asksForName(err)) setError(errorText(t, err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={info?.name ?? t('groups.joinTitle')} onClose={onClose}>
      {info === undefined ? (
        <p className="muted">{t('account.loading')}</p>
      ) : info === null ? (
        <p className="account-sheet__lead">{t('groups.linkGone')}</p>
      ) : done ? (
        <p className="account-sheet__lead">{t('groups.joined', { name: info.name })}</p>
      ) : (
        <>
          <p className="account-sheet__lead">
            {t('groups.joinLead', { name: info.name, owner: info.ownerName ?? '—' })}
          </p>
          <p className="muted">
            {t('groups.members', { count: info.members })}
            {info.tags.length ? ` · ${info.tags.join(', ')}` : ''}
          </p>
        </>
      )}
      {info && !done && myName.field}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="account-sheet__foot">
        <button type="button" className="btn" onClick={onClose}>
          {done || !info ? t('common.close') : t('common.cancel')}
        </button>
        {info && !done && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !myName.ready}
            onClick={() => (account.member ? void join() : setSignIn(true))}
          >
            {account.member ? t('groups.join') : t('private.signInToAccept')}
          </button>
        )}
      </div>
      {signIn && (
        <SignInSheet
          onClose={() => setSignIn(false)}
          onSignedIn={() => {
            setSignIn(false);
            void join();
          }}
          onPending={() => {
            setSignIn(false);
            void join();
          }}
        />
      )}
    </Sheet>
  );
}
