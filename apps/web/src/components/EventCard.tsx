import type { ReactNode } from 'react';
import type { NearbyEvent } from '@happow/core';
import { useI18n, type MessageKey } from '../i18n';
import { CategoryIcon, FlagNotice, GoButtons, useEventText } from './EventMeta';
import { Glyph, Icon } from './Icons';
import { FollowStar, PerformerChips } from './Follow';
import { CardUpdates } from './Posts';
import { PartyNotice } from './OpenPlaceCard';
import { InsideBlock } from './Inside';
import { useFeatures } from '../features';
import { isFamily, QuickLabels } from './Labels';
import { ChainChips } from './Chains';
import { SeatsLine } from './Seats';
import type { OpenPlace } from '../places';
import { en as RULE_KEYS } from '../i18n/en';

const RULE_ICONS: Record<string, ReactNode> = {
  pets: <Icon name="paw" size={15} />,
  accessibility: <Icon name="wheelchair" size={15} />,
  dress: <Icon name="shirt" size={15} />,
};

/** Known rule values get a translated label; free text from sources is shown as is. */
function ruleText(
  t: (key: MessageKey, params?: Record<string, string>) => string,
  key: string,
  value: string,
): string {
  const exact = `rule.${key}.${value}`;
  if (exact in RULE_KEYS) return t(exact as MessageKey);
  if (key === 'dress') return t('rule.dress', { value });
  return value;
}

type RuleFields = Pick<NearbyEvent, 'rules' | 'ageMin' | 'family'> & {
  categoryIds?: string[];
  /** Family mode let it through without age data. */
  familyUnconfirmed?: boolean;
};

/** Age limit, family mark and the source's free-text rules, one line each. */
function ruleItems(
  ev: RuleFields,
  t: (key: MessageKey, params?: Record<string, string>) => string,
): { key: string; icon: ReactNode; text: string }[] {
  const items = [];
  if (ev.ageMin !== null)
    items.push({
      key: 'age',
      icon: ev.ageMin >= 18 ? <strong>{ev.ageMin}+</strong> : '•',
      text: ev.ageMin === 0 ? t('rule.allAges') : t('rule.ageMin', { value: String(ev.ageMin) }),
    });
  const family = <Glyph id="family" size={15} />;
  if (isFamily(ev)) items.push({ key: 'family', icon: family, text: t('rule.family') });
  else if (ev.familyUnconfirmed)
    items.push({ key: 'family', icon: family, text: t('family.unconfirmed') });
  for (const [k, v] of Object.entries(ev.rules))
    if (v) items.push({ key: k, icon: RULE_ICONS[k] ?? '•', text: ruleText(t, k, v) });
  return items;
}

export function hasRules(ev: RuleFields): boolean {
  return (
    ev.ageMin !== null ||
    isFamily(ev) ||
    !!ev.familyUnconfirmed ||
    Object.values(ev.rules).some(Boolean)
  );
}

export function RuleList({ ev }: { ev: RuleFields }) {
  const { t } = useI18n();
  const items = ruleItems(ev, t);
  if (!items.length) return null;
  return (
    <ul className="rules">
      {items.map((i) => (
        <li key={i.key}>
          <span aria-hidden>{i.icon}</span> {i.text}
        </li>
      ))}
    </ul>
  );
}

export function EventCard({
  ev,
  now,
  onClose,
  onBack,
  onDetails,
  onGo,
  followed = false,
  party = null,
  onAgain,
  onChain,
}: {
  /** Shows the chains the event is a stop of; a chip isolates one on the map (PLAN.md step 10). */
  onChain?: (id: number) => void;
  /** An ended event the account added (Yesterday): "Do it again" copies it for a new date. */
  onAgain?: () => void;
  ev: NearbyEvent;
  now: Date;
  /** The place this event is at holds a private party now: said on the card. */
  party?: OpenPlace | null;
  /** A followed artist performs: the ★. */
  followed?: boolean;
  onClose: () => void;
  /** Opened from a list row: the arrow returns to the list where it was left. */
  onBack?: () => void;
  onDetails: () => void;
  /** Opens "Going there" (route inside the app). */
  onGo: () => void;
}) {
  const { t, lang } = useI18n();
  const follows = useFeatures().on('follows');
  const { running, when, price, distance, walk, categories } = useEventText(ev, now);
  const ended = Date.parse(ev.endAt) <= now.getTime();

  return (
    <article className="event-card" aria-labelledby={`ev-${ev.id}`}>
      <header className="event-card__head">
        {onBack && (
          <button type="button" className="icon-btn" onClick={onBack} aria-label={t('list.back')}>
            <Icon name="back" size={18} />
          </button>
        )}
        <CategoryIcon ev={ev} size={44} />
        <div className="event-card__titles">
          <div className="event-card__cats">
            {categories.map((c) => c.labels[lang]).join(' · ')}
            <span className={`badge badge--${ev.trust}`}>{t(`event.source.${ev.trust}`)}</span>
            {ev.verified === false && (
              <span className="badge badge--unverified">{t('event.unverified')}</span>
            )}
            {followed && <FollowStar />}
          </div>
          <h2 id={`ev-${ev.id}`}>
            <button type="button" className="link-btn" onClick={onDetails}>
              {ev.title}
            </button>
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('event.close')}>
          <Icon name="close" size={16} />
        </button>
      </header>

      <FlagNotice ev={ev} now={now} compact />
      {party && <PartyNotice place={party} timeZone={ev.timezone} named />}
      <CardUpdates ev={ev} now={now} onDetails={onDetails} />
      <p className="event-card__when">
        {running && <span className="now-pill">{t('event.now')}</span>}
        {ended && <span className="badge">{t('event.ended')}</span>}
        {when}
        <QuickLabels ev={ev} only={['free', 'length']} />
        {price && <span className="event-card__price">{price}</span>}
      </p>
      {ev.venue && (
        <p className="event-card__venue">
          <strong>{ev.venue.name}</strong>
          {ev.venue.address && <span> · {ev.venue.address}</span>}
        </p>
      )}
      <p className="event-card__distance">
        {distance} · {walk}
      </p>
      <InsideBlock inside={ev.inside} />
      <PerformerChips performers={ev.performers} />
      <SeatsLine ev={ev} now={now} />
      {onChain && <ChainChips eventId={ev.id} onChain={onChain} />}
      <RuleList ev={ev} />
      {ev.endEstimated && <p className="footnote">* {t('event.endEstimated')}</p>}

      {ended && !onAgain && follows && !!ev.performers?.length && (
        <p className="muted">{t('yesterday.followHint')}</p>
      )}
      <div className="event-card__actions">
        {!ended && <GoButtons ev={ev} onGo={onGo} />}
        {ended && onAgain && (
          <button type="button" className="btn btn--primary" onClick={onAgain}>
            <Icon name="plus" size={18} />
            {t('yesterday.again')}
          </button>
        )}
        <button type="button" className="btn" onClick={onDetails}>
          {t('event.details')}
        </button>
      </div>
    </article>
  );
}
