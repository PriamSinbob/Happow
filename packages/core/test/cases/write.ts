/** Writes core.json from define.ts: `pnpm core:cases`, after a change to a function it covers. */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { buildCases } from './define.js';

const file = fileURLToPath(new URL('./core.json', import.meta.url));
const options = { ...(await resolveConfig(file)), filepath: file };
writeFileSync(file, await format(JSON.stringify(buildCases()), options));
console.log(`wrote ${file}`);
