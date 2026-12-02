// Calculations of the TFT profile (pure functions, tests in tft-profile-metrics.spec.ts). The comp rules (main trait,
// main carry, cost-weighted similarity) are those of the comps module (tools/tft-stats/src/aggregate/boards.ts and
// comps.ts), so a game is named like the comps of the statistics pages.

import type { TftCatalog } from '../tft-data.service';
import type { TftComp } from '../logic/tft-types';

/** Compact game of the Worker (worker/riot/tft.js compactTftMatch). Units: [id, stars, items]; traits: [id, units, style]. */
export interface TftGamePlayer {
  puuid: string;
  name: string;
  tag: string;
  placement: number;
  level: number;
  lastRound: number;
  partner: number | null;
  augments: string[];
  traits: Array<[string, number, number]>;
  units: Array<[string, number, string[]]>;
}

export interface TftGame {
  id: string;
  queue: number;
  start: number;
  duration: number;
  patch: string;
  set: number;
  players: TftGamePlayer[];
}

export type TftQueueFilter = 'all' | 'ranked' | 'double_up' | 'hyper_roll';
export const TFT_QUEUE_IDS: Record<Exclude<TftQueueFilter, 'all'>, number[]> = { ranked: [1100], double_up: [1160], hyper_roll: [1130] };
export const isDoubleUp = (g: Pick<TftGame, 'queue'>) => g.queue === 1160;

export const ownerOf = (g: TftGame, puuid: string) => g.players.find((p) => p.puuid === puuid) ?? null;

/** Place shown: the team's place in Double Up (1 to 4), the player's otherwise. */
export const shownPlace = (g: TftGame, p: Pick<TftGamePlayer, 'placement'>) => (isDoubleUp(g) ? Math.ceil(p.placement / 2) : p.placement);

/** Top 4 and win: team places 1–2 and 1 in Double Up. */
export const isTop = (g: TftGame, p: TftGamePlayer) => (isDoubleUp(g) ? shownPlace(g, p) <= 2 : p.placement <= 4);
export const isWin = (g: TftGame, p: TftGamePlayer) => shownPlace(g, p) === 1;

/** Colour convention of a place: 1st gold, 2nd–4th green, 5th–7th neutral, 8th red (Double Up: team place × 2). */
export function placeTone(g: TftGame, p: TftGamePlayer): 'first' | 'top' | 'mid' | 'last' {
  const pl = isDoubleUp(g) ? shownPlace(g, p) * 2 - 1 : p.placement;
  return pl === 1 ? 'first' : pl <= 4 ? 'top' : pl <= 7 ? 'mid' : 'last';
}

// ---------- Summary ----------

export interface TftSummary {
  games: number;
  avgPlace: number;
  top4: number;
  wins: number;
  avgLevel: number;
  /** Count of each place 1..8 (individual placement). */
  histogram: number[];
}

export function summarizeTft(games: readonly TftGame[], puuid: string): TftSummary {
  const rows = games.map((g) => ({ g, p: ownerOf(g, puuid) })).filter((x): x is { g: TftGame; p: TftGamePlayer } => !!x.p);
  const n = rows.length;
  const histogram = Array.from({ length: 8 }, (_, i) => rows.filter((r) => r.p.placement === i + 1).length);
  return {
    games: n,
    avgPlace: n ? rows.reduce((s, r) => s + r.p.placement, 0) / n : 0,
    top4: n ? rows.filter((r) => isTop(r.g, r.p)).length / n : 0,
    wins: n ? rows.filter((r) => isWin(r.g, r.p)).length / n : 0,
    avgLevel: n ? rows.reduce((s, r) => s + r.p.level, 0) / n : 0,
    histogram,
  };
}

// ---------- Boards: main trait, carry, comp ----------

/** Main trait: active trait with at least two breakpoints, best style then most units (comps module rule). */
export function mainTraitOf(p: Pick<TftGamePlayer, 'traits'>, catalog: Pick<TftCatalog, 'trait'>): string | null {
  let trait: string | null = null;
  let best = -1;
  for (const [id, count, style] of p.traits) {
    const t = catalog.trait(id);
    if (!t || style <= 0 || t.breakpoints.length < 2) continue;
    const score = style * 100 + count;
    if (score > best || (score === best && trait !== null && id < trait)) {
      best = score;
      trait = id;
    }
  }
  return trait;
}

const isCompleted = (catalog: Pick<TftCatalog, 'item'>, id: string) => {
  const k = catalog.item(id)?.kind;
  return k === 'complete' || k === 'radiant' || k === 'artifact';
};

/** Main carry: the unit with the most completed items, then cost, then stars (comps module rule). */
export function carryOf(p: Pick<TftGamePlayer, 'units'>, catalog: Pick<TftCatalog, 'item' | 'champion'>): string | null {
  let carry: string | null = null;
  let best = 0;
  for (const [raw, stars, items] of p.units) {
    const id = catalog.champion(raw)?.variantOf ?? raw;
    const completed = items.filter((i) => isCompleted(catalog, i)).length;
    const score = completed * 100 + (catalog.champion(id)?.cost ?? 1) * 10 + stars;
    if (completed > 0 && score > best) {
      best = score;
      carry = id;
    }
  }
  return carry;
}

/** Similarity of two sets of champions, each weighted by its cost (shared cost / total cost). */
export function costSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>, cost: (id: string) => number): number {
  let shared = 0;
  let total = 0;
  for (const id of new Set([...a, ...b])) {
    const w = cost(id);
    total += w;
    if (a.has(id) && b.has(id)) shared += w;
  }
  return total ? shared / total : 0;
}

/** Minimum similarity (+ 0.1 for the same main trait) for a game to belong to a published comp (TFT_STATS_MIN_SIMILARITY). */
export const MIN_COMP_SIMILARITY = 0.45;

export interface PlayedComp {
  key: string;
  /** Published comp when the game matches one. */
  comp: TftComp | null;
  trait: string | null;
  carry: string | null;
  games: number;
  avgPlace: number;
  top4: number;
}

/**
 * Comps of the player: each game joins the most similar published comp (same rule as the comps module), else it is
 * grouped by main trait + main carry (the comps' naming rule).
 */
export function playedComps(games: readonly TftGame[], puuid: string, catalog: TftCatalog, comps: readonly TftComp[]): PlayedComp[] {
  const cost = (id: string) => catalog.champion(id)?.cost ?? 1;
  const groups = new Map<string, PlayedComp & { sum: number; tops: number }>();
  for (const g of games) {
    const p = ownerOf(g, puuid);
    if (!p) continue;
    const champions = new Set(p.units.map(([id]) => catalog.champion(id)?.variantOf ?? id));
    const trait = mainTraitOf(p, catalog);
    const carry = carryOf(p, catalog);
    let match: TftComp | null = null;
    let best = MIN_COMP_SIMILARITY;
    for (const c of comps) {
      const s = costSimilarity(champions, new Set(c.units.map((u) => u.id)), cost) + (c.trait === trait ? 0.1 : 0);
      if (s >= best) {
        best = s;
        match = c;
      }
    }
    const key = match ? match.id : `${trait ?? '-'}|${carry ?? '-'}`;
    const group = groups.get(key) ?? { key, comp: match, trait: match?.trait ?? trait, carry: match?.carry ?? carry, games: 0, avgPlace: 0, top4: 0, sum: 0, tops: 0 };
    group.games++;
    group.sum += p.placement;
    if (isTop(g, p)) group.tops++;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ sum, tops, ...g }) => ({ ...g, avgPlace: sum / g.games, top4: tops / g.games }))
    .sort((a, b) => b.games - a.games || a.avgPlace - b.avgPlace);
}

// ---------- Play style sliders (0–100) ----------

const DEFENSIVE = /ChainVest|NegatronCloak|GiantsBelt/i;
const PHYSICAL = /BFSword|RecurveBow|SparringGloves/i;
const MAGICAL = /NeedlesslyLargeRod|TearOfTheGoddess/i;

/** Components of the completed items held (an item's recipe; components held as such count too). */
function componentsHeld(p: TftGamePlayer, catalog: Pick<TftCatalog, 'item'>): string[] {
  return p.units.flatMap(([, , items]) =>
    items.flatMap((i) => {
      const item = catalog.item(i);
      if (!item) return [];
      if (item.kind === 'component') return [item.id];
      return item.recipe ?? [];
    })
  );
}

export interface PlayStyle {
  /** 0 = flexible … 100 = forces one comp: 100 × (1 − normalised entropy of the comps played). */
  force: number;
  /** 0 = frontline … 100 = damage: 100 × (1 − share of defensive components: Chain Vest, Negatron Cloak, Giant's Belt). */
  damage: number;
  /** 0 = physical … 100 = magical: share of AP components (Rod, Tear) among AD + AP ones (Sword, Bow, Gloves). */
  magic: number;
}

export function playStyle(games: readonly TftGame[], puuid: string, catalog: TftCatalog, comps: readonly TftComp[] = []): PlayStyle | null {
  const played = playedComps(games, puuid, catalog, comps);
  const n = played.reduce((s, c) => s + c.games, 0);
  if (n < 2) return null;
  const entropy = -played.reduce((s, c) => s + (c.games / n) * Math.log(c.games / n), 0);
  const force = 100 * (1 - entropy / Math.log(n));
  const components = games.flatMap((g) => {
    const p = ownerOf(g, puuid);
    return p ? componentsHeld(p, catalog) : [];
  });
  const defensive = components.filter((c) => DEFENSIVE.test(c)).length;
  const physical = components.filter((c) => PHYSICAL.test(c)).length;
  const magical = components.filter((c) => MAGICAL.test(c)).length;
  return {
    force: Math.max(0, Math.min(100, force)),
    damage: components.length ? 100 * (1 - defensive / components.length) : 50,
    magic: physical + magical ? (100 * magical) / (physical + magical) : 50,
  };
}

// ---------- Favourites ----------

export interface UsageLine {
  id: string;
  games: number;
  avgPlace: number;
}

function usage(games: readonly TftGame[], puuid: string, keys: (p: TftGamePlayer) => Iterable<string>): UsageLine[] {
  const acc = new Map<string, { games: number; sum: number }>();
  for (const g of games) {
    const p = ownerOf(g, puuid);
    if (!p) continue;
    for (const k of new Set(keys(p))) {
      const a = acc.get(k) ?? { games: 0, sum: 0 };
      a.games++;
      a.sum += p.placement;
      acc.set(k, a);
    }
  }
  return [...acc].map(([id, a]) => ({ id, games: a.games, avgPlace: a.sum / a.games })).sort((x, y) => y.games - x.games || x.avgPlace - y.avgPlace || x.id.localeCompare(y.id));
}

/** Active traits (style > 0) by games played. */
export const traitUsage = (games: readonly TftGame[], puuid: string) => usage(games, puuid, (p) => p.traits.filter(([, , style]) => style > 0).map(([id]) => id));
/** Champions (forms counted with their champion) by games played. */
export const unitUsage = (games: readonly TftGame[], puuid: string, catalog: Pick<TftCatalog, 'champion'>) =>
  usage(games, puuid, (p) => p.units.map(([id]) => catalog.champion(id)?.variantOf ?? id));
/** Items held by games played. */
export const itemUsage = (games: readonly TftGame[], puuid: string) => usage(games, puuid, (p) => p.units.flatMap(([, , items]) => items));

// ---------- Tags ----------

export type TftTag =
  | { kind: 'flexible' }
  | { kind: 'forcer' }
  | { kind: 'specialist'; trait: string }
  | { kind: 'top4-streak'; count: number }
  | { kind: 'level'; style: 'fast9' | 'fast8' };

export const TFT_TAG_RULES = { flexibleBelow: 35, forcerAbove: 65, specialistShare: 0.4, minStreak: 2, fast9: 8.6, fast8: 7.8, minGames: 5 } as const;

/**
 * Tags (games newest first):
 *   - « Flexible player » when the comp slider is under 35, « Forces a comp » above 65;
 *   - « {trait} specialist »: the same main trait (comps rule) in at least 40 % of the games;
 *   - « Top 4 streak »: 2 or more top 4 in a row, from the newest game;
 *   - « Fast 9 » / « Fast 8 »: mean final level ≥ 8.6 / ≥ 7.8 (rule of the comps' level style).
 * At least 5 games.
 */
export function tftTags(gamesNewestFirst: readonly TftGame[], puuid: string, catalog: TftCatalog, comps: readonly TftComp[] = []): TftTag[] {
  const games = gamesNewestFirst.filter((g) => ownerOf(g, puuid));
  if (games.length < TFT_TAG_RULES.minGames) return [];
  const tags: TftTag[] = [];
  const style = playStyle(games, puuid, catalog, comps);
  if (style && style.force < TFT_TAG_RULES.flexibleBelow) tags.push({ kind: 'flexible' });
  if (style && style.force > TFT_TAG_RULES.forcerAbove) tags.push({ kind: 'forcer' });
  const trait = usage(games, puuid, (p) => {
    const t = mainTraitOf(p, catalog);
    return t ? [t] : [];
  })[0];
  if (trait && trait.games / games.length >= TFT_TAG_RULES.specialistShare) tags.push({ kind: 'specialist', trait: trait.id });
  let streak = 0;
  for (const g of games) {
    if (!isTop(g, ownerOf(g, puuid)!)) break;
    streak++;
  }
  if (streak >= TFT_TAG_RULES.minStreak) tags.push({ kind: 'top4-streak', count: streak });
  const level = summarizeTft(games, puuid).avgLevel;
  if (level >= TFT_TAG_RULES.fast9) tags.push({ kind: 'level', style: 'fast9' });
  else if (level >= TFT_TAG_RULES.fast8) tags.push({ kind: 'level', style: 'fast8' });
  return tags;
}
