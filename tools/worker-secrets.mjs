#!/usr/bin/env node
// Writes the Worker secrets found in the environment (GitHub secrets of the deploy and preview workflows) to a JSON
// file for `wrangler deploy|versions upload --secrets-file`. Empty values are left out (the Worker keeps its
// current secret). Never prints a value.
import { writeFileSync } from 'node:fs';

const NAMES = ['RIOT_API_KEY', 'RIOT_API_KEY_TFT'];
const file = process.argv[2];
if (!file) {
  console.error('usage: node tools/worker-secrets.mjs <file.json>');
  process.exit(1);
}
const secrets = Object.fromEntries(NAMES.filter((n) => process.env[n]).map((n) => [n, process.env[n]]));
writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
console.log(`Worker secrets: ${Object.keys(secrets).join(', ') || 'none'}`);
