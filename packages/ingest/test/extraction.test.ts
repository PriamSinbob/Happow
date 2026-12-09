import { describe, expect, it } from 'vitest';
import { loadConfig } from '@happow/core';
import type { ExtractedEvent } from '@happow/extract';
import { inRegion } from '../src/adapters/extraction';
import { region } from './helpers';

const at = (city: string | null) => ({ address: { city } }) as ExtractedEvent;

/** How a source without Polish letters spells a name: no accents, Ł as L. */
const plain = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L');

describe('inRegion', () => {
  it('keeps an item without a city', () => {
    expect(inRegion(at(null), { region })).toBe(true);
  });

  it('drops a city the region does not list', () => {
    expect(inRegion(at('Nowhere-upon-Test'), { region })).toBe(false);
  });

  // Names come from config, so no town is named in code.
  const withL = loadConfig().regions.flatMap((r) =>
    (r.localities ?? Object.values(r.name))
      .filter((n) => /[Łł]/.test(n))
      .map((n) => [r.id, n, r] as const),
  );

  it('has localities with Ł or ł to check', () => {
    expect(withL.some(([, n]) => n.includes('Ł'))).toBe(true);
  });

  it.each(withL)('%s: %s matches its plain, lowercase and uppercase spellings', (_, name, r) => {
    for (const city of [plain(name), name.toLowerCase(), name.toUpperCase()]) {
      expect(inRegion(at(city), { region: r }), city).toBe(true);
    }
  });
});
