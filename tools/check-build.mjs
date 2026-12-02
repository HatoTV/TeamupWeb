#!/usr/bin/env node
// Checks the browser build (run after `ng build` by `npm run check` and by the deploy workflows):
//   - never a Riot API key nor a direct call to Riot's API (keys live only in the Worker secrets);
//   - with --production: no TFT test data (fixtures folder, synthetic players) and no « test data » banner text.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const production = process.argv.includes('--production');
const DIR = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/teamup-web/browser';
const PATTERNS = [
  /RGAPI-[0-9a-f-]{8,}/i,
  /X-Riot-Token/i,
  /api\.riotgames\.com/i,
  ...(process.env.RIOT_API_KEY ? [process.env.RIOT_API_KEY] : []),
  ...(process.env.RIOT_API_KEY_TFT ? [process.env.RIOT_API_KEY_TFT] : []),
  // Banner and data of TFT_DATA_SOURCE=fixtures (tools/public-flags.mjs, tools/tft-stats/src/fixtures/).
  ...(production ? ['Données de test (TFT)', 'Test data (TFT)', 'SYNTHETIC-0', 'PSEUDO-0', 'data/tft/fixtures/stats'] : []),
];
const bad = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|mjs|html|json|txt|css|map)$/.test(name)) {
      const text = readFileSync(path, 'utf8');
      for (const p of PATTERNS) if (typeof p === 'string' ? text.includes(p) : p.test(text)) bad.push(`${path}: ${p}`);
    }
  }
}
walk(DIR);
if (production && existsSync(join(DIR, 'data/tft/fixtures'))) bad.push(`${DIR}/data/tft/fixtures: TFT test data in a production build`);
if (bad.length) {
  console.error(`Riot key or direct Riot API call in the client build:\n${bad.map((b) => b.replace(process.env.RIOT_API_KEY ?? '\0', '<key>')).join('\n')}`);
  process.exit(1);
}
console.log(`No Riot key${production ? ', no TFT test data' : ''} in ${DIR}.`);
