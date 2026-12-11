import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCases } from './cases/define.js';

// The native apps check their ports against core.json, so it must say what this code does now.
describe('shared test cases', () => {
  it('core.json is current (run `pnpm core:cases` after changing a function it covers)', () => {
    const file = JSON.parse(readFileSync(new URL('./cases/core.json', import.meta.url), 'utf8'));
    expect(file).toEqual(JSON.parse(JSON.stringify(buildCases())));
  });
});
