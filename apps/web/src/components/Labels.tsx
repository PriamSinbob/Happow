import type { ReactNode } from 'react';
import type { NearbyEvent, QuickLabel } from '@happow/core';
import { categoriesById, config } from '../config';
import { formatDuration } from '../format';
import { useI18n } from '../i18n';
import { Glyph, Icon } from './Icons';

/**
 * Quick-view labels (PLAN.md step 9): wordless marks on rows and cards, so people choose without
 * opening the details. Only what is said for sure, and only good news: free, for children, 18+,
 * how long, step-free, pets welcome. The order and how many fit a row are in `labels`.
 */
const { labels } = config.app;

/** Family events: marked so, or in a category that is always for families (kids). */
export const isFamily = (
  ev: Pick<NearbyEvent, 'family'> & { categoryIds?: readonly string[] },
): boolean =>
  !!ev.family ||
  (ev.family === null && !!ev.categoryIds?.some((c) => categoriesById.get(c)?.family === 'yes'));

function mark(ev: NearbyEvent, label: QuickLabel, t: ReturnType<typeof useI18n>['t']) {
  const ms = Date.parse(ev.endAt) - Date.parse(ev.startAt);
  const min = Math.round(ms / 60_000);
  const items: Record<QuickLabel, () => { icon: ReactNode; text: string } | null> = {
    free: () =>
      ev.isFree ? { icon: <Icon name="ticketFree" size={14} />, text: t('event.free') } : null,
    family: () =>
      isFamily(ev) ? { icon: <Glyph id="family" size={14} />, text: t('rule.family') } : null,
    age: () =>
      ev.ageMin !== null && ev.ageMin >= 18
        ? {
            icon: <strong>{ev.ageMin}+</strong>,
            text: t('rule.ageMin', { value: String(ev.ageMin) }),
          }
        : null,
    length: () =>
      !ev.endEstimated && min > 0 && min <= labels.maxLengthHours * 60
        ? { icon: <span>{formatDuration(min)}</span>, text: formatDuration(min) }
        : null,
    stepFree: () =>
      ev.rules.accessibility === 'wheelchair' || ev.rules.accessibility === 'step-free'
        ? {
            icon: <Icon name="wheelchair" size={14} />,
            text: t(`rule.accessibility.${ev.rules.accessibility}`),
          }
        : null,
    pets: () =>
      ev.rules.pets === 'allowed'
        ? { icon: <Icon name="paw" size={14} />, text: t('rule.pets.allowed') }
        : null,
  };
  return items[label]();
}

/** The labels an event has, in config order; `only` narrows them, `max` cuts them. */
export function QuickLabels({
  ev,
  only,
  max = labels.maxOnRow,
  className,
}: {
  /** Shown as its own line (a venue line without a date): the row's meta class. */
  className?: string;
  ev: NearbyEvent;
  only?: readonly QuickLabel[];
  max?: number;
}) {
  const { t } = useI18n();
  const shown = labels.order
    .filter((l) => !only || only.includes(l))
    .map((l) => ({ l, m: mark(ev, l, t) }))
    .filter((x) => x.m)
    .slice(0, max);
  if (!shown.length) return null;
  return (
    <span className={className ? `quick-labels ${className}` : 'quick-labels'}>
      {shown.map(({ l, m }) => (
        <span key={l} className="quick-label" role="img" aria-label={m!.text} title={m!.text}>
          {m!.icon}
        </span>
      ))}
    </span>
  );
}
