import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { BUILT } from '../src/features';

/** PLAN.md step 5: a new device starts small and is offered one feature per visit. */

async function fresh() {
  vi.resetModules();
  return import('../src/features');
}

const offers = [...config.app.onboarding.offers]
  .filter((o) => (BUILT as readonly string[]).includes(o.feature))
  .sort((a, b) => a.afterOpens - b.afterOpens);

describe('features and offers', () => {
  beforeEach(() => localStorage.clear());

  it('starts a new device small, with the welcome first and no offer on that visit', async () => {
    const { features, initFeatures } = await fresh();
    initFeatures();
    expect(features.welcomed()).toBe(false);
    for (const o of offers) expect(features.on(o.feature)).toBe(false);
    expect(features.due()).toBeNull();
  });

  it('keeps everything on for a device that used Happow before', async () => {
    localStorage.setItem('happow:theme', 'dark');
    const { features, initFeatures } = await fresh();
    initFeatures();
    expect(features.welcomed()).toBe(true);
    for (const o of offers) expect(features.on(o.feature)).toBe(true);
    expect(features.due()).toBeNull();
  });

  it('offers the first feature due, once, and one per visit', async () => {
    let m = await fresh();
    m.initFeatures();
    m.features.setWelcomed(true);
    for (let i = 1; i < offers[0]!.afterOpens; i++) {
      m = await fresh();
      m.initFeatures();
    }
    expect(m.features.due()).toBe(offers[0]!.feature);
    m.features.answer(offers[0]!.feature, true);
    expect(m.features.on(offers[0]!.feature)).toBe(true);
    // Not another on this visit, nor the same one on the next.
    expect(m.features.due()).toBeNull();
    m = await fresh();
    m.initFeatures();
    expect(m.features.due()).toBeNull();
  });
});
