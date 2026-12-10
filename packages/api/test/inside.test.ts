import { describe, expect, it } from 'vitest';
import { loadConfig } from '@happow/core';
import { cleanInside } from '../src/submissions';

const cfg = loadConfig().app.inside;

describe('cleanInside', () => {
  it('keeps the parts given and drops empty ones', () => {
    expect(cleanInside({ floor: 0, flat: ' 12 ', note: '' }, cfg)).toEqual({
      floor: 0,
      flat: '12',
    });
    expect(cleanInside({ note: '  ' }, cfg)).toBeNull();
    expect(cleanInside(null, cfg)).toBeNull();
  });

  it('refuses a floor outside the configured range', () => {
    expect(() => cleanInside({ floor: cfg.maxFloor + 1 }, cfg)).toThrow();
    expect(() => cleanInside({ floor: cfg.minFloor - 1 }, cfg)).toThrow();
  });
});
