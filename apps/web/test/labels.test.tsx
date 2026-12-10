import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { NearbyEvent } from '@happow/core';
import { QuickLabels } from '../src/components/Labels';
import { I18nProvider } from '../src/i18n';

/** PLAN.md step 9: only what is said for sure, good news only, cut to the row's room. */

const ev = (over: Partial<NearbyEvent>): NearbyEvent =>
  ({
    startAt: '2026-12-10T18:00:00Z',
    endAt: '2026-12-10T20:00:00Z',
    endEstimated: false,
    isFree: false,
    ageMin: null,
    family: null,
    categoryIds: ['music'],
    rules: {},
    ...over,
  }) as NearbyEvent;

const labels = (e: NearbyEvent, max?: number) =>
  [
    ...render(
      <I18nProvider initial="en">
        <QuickLabels ev={e} max={max} />
      </I18nProvider>,
    ).container.querySelectorAll('.quick-label'),
  ].map((l) => l.getAttribute('aria-label'));

describe('quick-view labels', () => {
  it('marks free, the length and pets welcome, not an estimated end or no pets', () => {
    expect(labels(ev({ isFree: true, rules: { pets: 'allowed' } }), 6)).toEqual([
      'Free',
      '2 h',
      'Pets welcome',
    ]);
    expect(labels(ev({ endEstimated: true, rules: { pets: 'no' } }))).toEqual([]);
  });

  it('keeps the first ones that fit the row', () => {
    const all = ev({ isFree: true, ageMin: 18, rules: { accessibility: 'step-free' } });
    expect(labels(all, 2)).toEqual(['Free', 'Ages 18+']);
  });
});
