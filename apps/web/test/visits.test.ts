import { describe, expect, it } from 'vitest';
import { repeatStart } from '../src/visits';

/** PLAN.md step 8: a repeat visit the same evening starts a step wider, or later at the widest. */

const opts = { withinHours: 4, laterMinutes: 60, detentsM: [250, 500, 1000, 2000], maxM: 2000 };
const h = 3_600_000;
const now = 10 * h;

describe('repeat visits', () => {
  it('starts as it was on a first visit or after the window', () => {
    expect(repeatStart(null, now, 500, opts)).toEqual({ radiusM: 500, laterMin: 0 });
    expect(repeatStart(now - 5 * h, now, 500, opts)).toEqual({ radiusM: 500, laterMin: 0 });
  });

  it('goes one detent wider within the window, also from between detents', () => {
    expect(repeatStart(now - h, now, 500, opts)).toEqual({ radiusM: 1000, laterMin: 0 });
    expect(repeatStart(now - h, now, 700, opts)).toEqual({ radiusM: 1000, laterMin: 0 });
  });

  it('looks later instead when the reach is already the widest', () => {
    expect(repeatStart(now - h, now, 2000, opts)).toEqual({ radiusM: 2000, laterMin: 60 });
  });
});
