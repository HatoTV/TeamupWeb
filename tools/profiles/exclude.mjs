#!/usr/bin/env node
// Adds a profile to the exclusion list (removal request from the privacy page): writes the SHA-256 of the Riot ID key
// (`gamename#tag`, lower case, no spaces) — or of a PUUID — to worker/riot/exclusions.js. The list names nobody.
// Usage: node tools/profiles/exclude.mjs "Pseudo#TAG" | --puuid <puuid>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../../worker/riot/exclusions.js', import.meta.url);
const [arg, value] = process.argv.slice(2);
let text;
if (arg === '--puuid' && value) text = value;
else if (arg && arg.includes('#')) {
  const i = arg.lastIndexOf('#');
  text = `${arg.slice(0, i).toLowerCase().replace(/\s+/g, '')}#${arg.slice(i + 1).trim().toLowerCase()}`;
} else {
  console.error('usage: node tools/profiles/exclude.mjs "Pseudo#TAG" | --puuid <puuid>');
  process.exit(1);
}
const hash = createHash('sha256').update(text).digest('hex');
const source = readFileSync(FILE, 'utf8');
const match = /export const EXCLUDED_HASHES = \[([^\]]*)\];/.exec(source);
const list = [...(match?.[1] ?? '').matchAll(/'([0-9a-f]{64})'/g)].map((m) => m[1]);
if (list.includes(hash)) {
  console.log('Already excluded.');
} else {
  list.push(hash);
  const body = list.map((h) => `\n  '${h}',`).join('') + '\n';
  writeFileSync(FILE, source.replace(/export const EXCLUDED_HASHES = \[[^\]]*\];/, `export const EXCLUDED_HASHES = [${body}];`));
  console.log('Excluded (deploy to apply). Also delete its cached objects: wrangler r2 object list teamupp-profiles --prefix lol/p/');
}
