#!/usr/bin/env node
// Fails when the browser build contains a Riot API key or calls Riot's API directly (keys live only in the Worker
// secrets). Run after `ng build` by `npm run check` and by the deploy workflow.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.argv[2] ?? 'dist/teamup-web/browser';
const PATTERNS = [/RGAPI-[0-9a-f-]{8,}/i, /X-Riot-Token/i, /api\.riotgames\.com/i, ...(process.env.RIOT_API_KEY ? [process.env.RIOT_API_KEY] : [])];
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
if (bad.length) {
  console.error(`Riot key or direct Riot API call in the client build:\n${bad.map((b) => b.replace(process.env.RIOT_API_KEY ?? '\0', '<key>')).join('\n')}`);
  process.exit(1);
}
console.log(`No Riot key in ${DIR}.`);
