import { useState } from 'react';
import type { Feature } from '@happow/core';
import { BUILT, features, useFeatures } from '../features';
import { useI18n } from '../i18n';
import { Icon, type IconName } from './Icons';
import { Sheet } from './Sheet';

/** One glyph per feature, from the existing set. */
export const FEATURE_ICON: Record<Feature, IconName> = {
  groups: 'users',
  yesterday: 'clock',
  deals: 'wallet',
  chains: 'link',
  help: 'shield',
  follows: 'star',
  atlas: 'map',
  dice: 'dice',
  queue: 'calendar',
};

const STEPS = [
  { icon: 'map', title: 'welcome.map.title', body: 'welcome.map.body' },
  { icon: 'clock', title: 'welcome.time.title', body: 'welcome.time.body' },
  { icon: 'bookmark', title: 'welcome.save.title', body: 'welcome.save.body' },
  { icon: 'plus', title: 'welcome.add.title', body: 'welcome.add.body' },
] as const;

/** The short welcome on a new device's first open: four cards, then the map. */
export function Welcome({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const done = () => {
    features.setWelcomed(true);
    onDone();
  };
  const last = step === STEPS.length - 1;
  const card = STEPS[step]!;
  return (
    <Sheet title={t(card.title)} onClose={done}>
      <div className="welcome">
        <span className="welcome__icon" aria-hidden>
          <Icon name={card.icon} size={40} strokeWidth={1.6} />
        </span>
        <p>{t(card.body)}</p>
        <div
          className="welcome__dots"
          role="img"
          aria-label={t('welcome.step', { n: step + 1, of: STEPS.length })}
        >
          {STEPS.map((s, i) => (
            <span key={s.icon} className={i === step ? 'is-on' : ''} />
          ))}
        </div>
        <div className="welcome__actions">
          {!last && (
            <button type="button" className="inline-link" onClick={done}>
              {t('welcome.skip')}
            </button>
          )}
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => (last ? done() : setStep(step + 1))}
          >
            {t(last ? 'welcome.start' : 'welcome.next')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** A later feature, offered once: "Try it" turns it on; either way it says where the switch is. */
export function FeatureOffer({ feature, onClose }: { feature: Feature; onClose: () => void }) {
  const { t } = useI18n();
  const answer = (accepted: boolean) => {
    features.answer(feature, accepted);
    onClose();
  };
  return (
    <Sheet title={t(`feature.${feature}`)} onClose={() => answer(false)}>
      <div className="welcome">
        <span className="welcome__icon" aria-hidden>
          <Icon name={FEATURE_ICON[feature]} size={40} strokeWidth={1.6} />
        </span>
        <p>{t(`feature.${feature}.hint`)}</p>
        <p className="muted">{t('offer.inSettings')}</p>
        <div className="welcome__actions">
          <button type="button" className="inline-link" onClick={() => answer(false)}>
            {t('offer.notNow')}
          </button>
          <button type="button" className="btn btn--primary" onClick={() => answer(true)}>
            {t('offer.try')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** Settings: a switch for every feature, and the welcome again. */
export function FeatureSwitches({ onWelcome }: { onWelcome: () => void }) {
  const { t } = useI18n();
  const on = useFeatures().on;
  return (
    <div className="about__card">
      {BUILT.map((f) => (
        <label key={f} className="about__row feature-switch">
          <span className="feature-switch__name">
            <Icon name={FEATURE_ICON[f]} size={18} />
            <span>
              {t(`feature.${f}`)}
              <span className="field__hint">{t(`feature.${f}.hint`)}</span>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={on(f)}
            onChange={(e) => features.set(f, e.target.checked)}
          />
        </label>
      ))}
      <div className="about__row">
        <button type="button" className="inline-link" onClick={onWelcome}>
          {t('welcome.again')}
        </button>
      </div>
    </div>
  );
}
