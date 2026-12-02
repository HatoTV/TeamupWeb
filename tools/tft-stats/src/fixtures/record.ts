// Records REAL TFT fixtures with a personal development key (RIOT_DEV_KEY in .env.local at the repository root or in
// tools/tft-stats/.env, valid 24 h; never committed, never used on previews or in production, never printed):
// a few hundred recent ranked games of EUW1 (Challenger → Platinum) and the matching league lists.
// Before writing, PUUIDs, riotIdGameName and riotIdTagline are PSEUDONYMISED, consistently across every file.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RiotClient } from '../../../lol-stats/src/riot/client.ts';
import type { Platform } from '../../../lol-stats/src/riot/routing.ts';
import { REPO_DIR, PACKAGE_DIR } from '../config.ts';
import { FIXTURES_DIR, RiotTftSource, type ApexTier, type DivisionTier, type FixtureMeta } from '../source/source.ts';
import { patchOfGameVersion } from '../extract.ts';

/** RIOT_DEV_KEY from the environment, `.env.local` (repository) or `tools/tft-stats/.env`. */
export function devKey(): string | null {
  if (process.env['RIOT_DEV_KEY']) return process.env['RIOT_DEV_KEY']!;
  for (const file of [join(REPO_DIR, '.env.local'), join(PACKAGE_DIR, '.env')]) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .find((l) => /^\s*RIOT_DEV_KEY\s*=/.test(l));
    const value = line?.slice(line.indexOf('=') + 1).trim();
    if (value) return value;
  }
  return null;
}

/** Consistent pseudonyms: same input → same output in every file. */
export class Pseudonymiser {
  private readonly puuids = new Map<string, string>();
  private readonly names = new Map<string, { gameName: string; tagLine: string }>();

  puuid(real: string): string {
    let p = this.puuids.get(real);
    if (!p) this.puuids.set(real, (p = `PSEUDO-${String(this.puuids.size + 1).padStart(5, '0')}-`.padEnd(78, 'x')));
    return p;
  }

  riotId(realPuuid: string): { gameName: string; tagLine: string } {
    let n = this.names.get(realPuuid);
    if (!n) this.names.set(realPuuid, (n = { gameName: `Joueur ${String(this.names.size + 1).padStart(4, '0')}`, tagLine: 'PSD' }));
    return n;
  }

  /** Pseudonymised accounts (account-v1 shape) of every player named so far. */
  accounts(): Array<{ puuid: string; gameName: string; tagLine: string }> {
    return [...this.names].map(([real, n]) => ({ puuid: this.puuid(real), ...n }));
  }

  /** Replaces every PUUID and Riot ID of a Riot response (deep copy). */
  apply<T>(value: T): T {
    const walk = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(o)) {
          if (k === 'puuid' && typeof x === 'string') out[k] = this.puuid(x);
          else if (k === 'participants' && Array.isArray(x) && x.every((p) => typeof p === 'string')) out[k] = x.map((p) => this.puuid(p as string));
          else if (k === 'riotIdGameName' && typeof o['puuid'] === 'string') out[k] = this.riotId(o['puuid'] as string).gameName;
          else if (k === 'riotIdTagline' && typeof o['puuid'] === 'string') out[k] = this.riotId(o['puuid'] as string).tagLine;
          else if (k === 'riotId' && typeof o['puuid'] === 'string') out[k] = `${this.riotId(o['puuid'] as string).gameName}#PSD`;
          else out[k] = walk(x);
        }
        return out;
      }
      return v;
    };
    return walk(value) as T;
  }
}

export async function recordFixtures(options: { matches?: number; dir?: string; platform?: Platform } = {}): Promise<FixtureMeta> {
  const key = devKey();
  if (!key) throw new Error('RIOT_DEV_KEY missing (.env.local): synthetic fixtures are used instead');
  const platform = options.platform ?? 'EUW1';
  const dir = options.dir ?? FIXTURES_DIR;
  const target = options.matches ?? 300;
  const source = new RiotTftSource(new RiotClient({ apiKey: key }));
  const pseudo = new Pseudonymiser();
  const files = new Map<string, unknown>();
  const put = (path: string, value: unknown) => files.set(path, pseudo.apply(value));

  // Ladders (ranked): apex lists and the first page of Diamond I → Platinum I.
  const sampled: string[] = [];
  for (const tier of ['CHALLENGER', 'GRANDMASTER', 'MASTER'] as ApexTier[]) {
    const list = await source.apexLeague(platform, tier, 'ranked');
    if (!list) continue;
    put(`${platform}/league/ranked/${tier}.json`, list);
    sampled.push(...list.entries.slice(0, 8).map((e) => e.puuid));
  }
  for (const tier of ['DIAMOND', 'EMERALD', 'PLATINUM'] as DivisionTier[]) {
    const entries = await source.leagueEntries(platform, tier, 'I', 1, 'ranked');
    if (!entries) continue;
    put(`${platform}/entries/ranked/${tier}-I-1.json`, entries);
    sampled.push(...entries.slice(0, 8).map((e) => e.puuid));
  }

  // Recent games of the sampled players, until `target` games.
  const seen = new Set<string>();
  let patch: string | null = null;
  let set = 0;
  const since = Math.floor(Date.now() / 1000) - 7 * 86400;
  for (const puuid of sampled) {
    if (seen.size >= target) break;
    const ids = (await source.matchIds(platform, puuid, since, 20)) ?? [];
    put(`${platform}/ids/${puuid}.json`, ids);
    for (const id of ids) {
      if (seen.size >= target || seen.has(id)) continue;
      const m = await source.match(platform, id);
      if (!m || (m.info.queue_id !== 1100 && m.info.queue_id !== 1160)) continue;
      seen.add(id);
      patch ??= patchOfGameVersion(m.info.game_version);
      set ||= m.info.tft_set_number;
      put(`${platform}/matches/${id}.json`, m);
    }
  }

  // Profiles of a few sampled players (TFT profile page).
  for (const puuid of sampled.slice(0, 10)) {
    const summoner = await source.summoner(platform, puuid);
    if (summoner) put(`${platform}/summoners/${puuid}.json`, summoner);
    const entries = await source.leagueByPuuid(platform, puuid);
    if (entries) put(`${platform}/by-puuid/${puuid}.json`, entries);
    pseudo.riotId(puuid);
  }
  files.set(`${platform}/accounts.json`, pseudo.accounts());
  // Files are keyed by real PUUIDs above: rename them to the pseudonyms.
  for (const [path, value] of [...files]) {
    const renamed = path.replace(/[A-Za-z0-9_-]{70,90}(?=\.json$)/, (real) => pseudo.puuid(real));
    if (renamed !== path) {
      files.delete(path);
      files.set(renamed, value);
    }
  }

  rmSync(dir, { recursive: true, force: true });
  for (const [path, value] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(value));
  }
  const [major, minor] = (patch ?? '0.0').split('.').map(Number);
  const meta: FixtureMeta = {
    synthetic: false,
    recorded: true,
    set,
    patch: patch ?? '0.0',
    previousPatch: minor ? `${major}.${minor! - 1}` : null,
    generatedAt: new Date().toISOString(),
    platforms: [platform],
    matches: seen.size,
  };
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(`Recorded ${seen.size} games (${source.stats.requests} requests, ${source.stats.invalid} invalid responses ignored), pseudonymised.`);
  return meta;
}
