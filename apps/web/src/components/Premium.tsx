import { earlyUsersStart, entitlementsFor } from '@happow/core';
import { useAccount } from '../account';
import { config, region } from '../config';
import { useI18n } from '../i18n';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

/** Tabler sparkles, filled: the premium mark. */
export function PremiumMark({ size = 14, label }: { size?: number; label?: string }) {
  return (
    <svg
      className="premium-mark"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z" />
    </svg>
  );
}

/**
 * The last day a plan applies, from its end instant (midnight after it, local time):
 * "30.11.2026" / "30 Nov 2026".
 */
export function planLastDay(endsAt: string, lang: 'pl' | 'en'): string {
  const last = new Date(new Date(endsAt).getTime() - 1);
  return new Intl.DateTimeFormat(lang === 'pl' ? 'pl-PL' : 'en-GB', {
    day: lang === 'pl' ? '2-digit' : 'numeric',
    month: lang === 'pl' ? '2-digit' : 'short',
    year: 'numeric',
    timeZone: region.timezone,
  }).format(last);
}

const premium = entitlementsFor(config.plans, 'premium');
const free = entitlementsFor(config.plans, 'account');

/**
 * What premium adds over the free account, worked out from config/plans.json so moving a
 * feature between plans needs no code: every allowance that is larger and every switch that is
 * on only in premium.
 */
export function premiumExtras(): (keyof typeof premium)[] {
  return (Object.keys(premium) as (keyof typeof premium)[]).filter(
    (k) => Number(premium[k]) > Number(free[k]),
  );
}

/**
 * The instant early users stop being made (for "accounts made by <its last day>"), as ISO; null
 * when there are none or that day has passed.
 */
export function earlyUsersBefore(now = new Date()): string | null {
  const early = config.plans.earlyUsers;
  if (!early) return null;
  const start = earlyUsersStart(early, region.timezone);
  return now < start ? start.toISOString() : null;
}

/** What premium unlocks. No buy button while no payment provider is configured. */
export function PremiumSheet({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const { me } = useAccount();
  const early = me?.planSource === 'early_access' && me.planEndsAt ? me.planEndsAt : null;
  const earlyUser = me?.planSource === 'early_user';
  const before = earlyUsersBefore();
  return (
    <Sheet
      title={
        <>
          <PremiumMark size={18} />
          {t('premium.title')}
        </>
      }
      onClose={onClose}
    >
      <p className="account-sheet__lead">{t('premium.lead')}</p>
      <ul className="perks">
        {premiumExtras().map((k) => (
          <li key={k}>
            <Icon name="check" size={18} />
            <span>
              {typeof premium[k] === 'number'
                ? t(`premium.more.${k}` as never, { free: free[k], premium: premium[k] } as never)
                : t(`premium.has.${k}` as never)}
            </span>
          </li>
        ))}
      </ul>
      <p className="account-note">{t('premium.freeAll')}</p>
      {earlyUser ? (
        <p className="account-note">{t('premium.earlyUser')}</p>
      ) : early ? (
        <p className="account-note">{t('premium.early', { date: planLastDay(early, lang) })}</p>
      ) : before ? (
        <p className="account-note">
          {t('premium.earlyUsers', { date: planLastDay(before, lang) })}
        </p>
      ) : (
        <p className="account-note">{t('premium.notOnSale')}</p>
      )}
      <div className="account-sheet__foot">
        <button type="button" className="btn" onClick={onClose}>
          {t('premium.ok')}
        </button>
      </div>
    </Sheet>
  );
}
