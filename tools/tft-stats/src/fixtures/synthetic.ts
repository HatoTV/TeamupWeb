// SYNTHETIC TFT fixtures (fallback when no recorded games exist): Riot-shaped responses generated from the static set
// data, never from Riot. Games of 8 players with unique placements 1 to 8, levels 7 to 10, traits computed with the
// team builder's function (src/app/tft/logic/synergies.ts), augments of the set. Riot IDs are visibly fake
// (« Testeur 001#FIX »). Marked `"synthetic": true` in meta.json. Output: tools/tft-fixtures/ (Git-ignored).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TftStatic, TraitStyle } from '../../../../src/app/tft/logic/tft-types.ts';
import { computeSynergies, synergyLookup } from '../../../../src/app/tft/logic/synergies.ts';
import { LEAGUE_QUEUES, QUEUE_IDS } from '../config.ts';
import type { TftLeagueEntryDto, TftMatchDto } from '../source/riot-schema.ts';
import type { FixtureMeta } from '../source/source.ts';

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Trait style of the API: 0 inactive, 1 bronze, 2 silver, 3 gold, 4 chromatic (unique traits: gold). */
const API_STYLE: Record<TraitStyle, number> = { bronze: 1, silver: 2, gold: 3, prismatic: 4, unique: 3 };
const TIER_PLAN: Array<[string, number]> = [
  ['CHALLENGER', 12],
  ['GRANDMASTER', 18],
  ['MASTER', 40],
  ['DIAMOND', 60],
  ['EMERALD', 45],
  ['PLATINUM', 35],
];
const APEX = new Set(['CHALLENGER', 'GRANDMASTER', 'MASTER']);

export interface SyntheticOptions {
  data: TftStatic;
  augments: string[];
  patch: string;
  previousPatch: string | null;
  platform?: string;
  matches?: number;
  seed?: number;
  now?: number;
  dir: string;
}

interface Player {
  puuid: string;
  gameName: string;
  tagLine: string;
  tier: string;
  lp: number;
}

interface Archetype {
  units: string[];
  carries: Array<{ unit: string; items: string[] }>;
  strength: number;
  popularity: number;
  level: number;
  reroll: boolean;
  variant: { out: string; in: string };
}

const puuidOf = (n: number) => `SYNTHETIC-${String(n).padStart(4, '0')}-`.padEnd(78, 'x');

export function writeSyntheticFixtures(o: SyntheticOptions): FixtureMeta {
  const platform = o.platform ?? 'EUW1';
  const random = rng(o.seed ?? 18);
  const now = o.now ?? Date.now();
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const lookup = synergyLookup(o.data);
  const champions = o.data.champions.filter((c) => !c.variantOf);
  const cost = new Map(champions.map((c) => [c.id, c.cost]));
  const complete = o.data.items.filter((i) => i.kind === 'complete' && !/Tactician/i.test(i.id)).map((i) => i.id);
  const emblems = o.data.items.filter((i) => i.kind === 'emblem').map((i) => i.id);
  const traits = o.data.traits.filter((t) => t.breakpoints.length >= 2 && champions.filter((c) => c.traits.includes(t.id)).length >= 4);

  rmSync(o.dir, { recursive: true, force: true });
  const write = (path: string, value: unknown) => {
    const file = join(o.dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };

  // ---------- players and ladders ----------
  const players: Player[] = [];
  let n = 0;
  for (const [tier, count] of TIER_PLAN) {
    for (let i = 0; i < count; i++) {
      n++;
      players.push({
        puuid: puuidOf(n),
        gameName: `Testeur ${String(n).padStart(3, '0')}`,
        tagLine: 'FIX',
        tier,
        lp: APEX.has(tier) ? Math.round(1400 - n * 6 + random() * 5) : Math.floor(random() * 100),
      });
    }
  }
  for (const queue of ['ranked', 'double_up'] as const) {
    for (const [tier] of TIER_PLAN) {
      const list = players.filter((p) => p.tier === tier);
      if (APEX.has(tier)) {
        write(`${platform}/league/${queue}/${tier}.json`, {
          tier,
          queue: LEAGUE_QUEUES[queue],
          entries: list.map((p) => ({ puuid: p.puuid, leaguePoints: p.lp, rank: 'I', wins: 40 + Math.floor(random() * 80), losses: 160 + Math.floor(random() * 120), hotStreak: false, veteran: false, freshBlood: false, inactive: false })),
        });
      } else {
        write(
          `${platform}/entries/${queue}/${tier}-I-1.json`,
          list.map((p): TftLeagueEntryDto => ({ puuid: p.puuid, queueType: LEAGUE_QUEUES[queue], tier, rank: 'I', leaguePoints: p.lp, wins: 20 + Math.floor(random() * 40), losses: 80 + Math.floor(random() * 80) }))
        );
      }
    }
  }

  // ---------- comps (archetypes) ----------
  const archetypes: Archetype[] = traits.slice(0, 12).map((trait, k) => {
    const members = champions.filter((c) => c.traits.includes(trait.id)).sort((a, b) => b.cost - a.cost);
    const target = Math.min(members.length, trait.breakpoints[1]?.min ?? 4);
    const units = members.slice(0, target).map((c) => c.id);
    const level = k % 4 === 0 ? 9 : k % 4 === 3 ? 7 : 8;
    while (units.length < Math.max(level, 7)) {
      const shared = champions.filter((c) => !units.includes(c.id) && c.traits.some((t) => units.some((u) => lookup.champion(u)!.traits.includes(t))));
      units.push(pick(shared.length ? shared : champions.filter((c) => !units.includes(c.id))).id);
    }
    const range = (u: string) => champions.find((c) => c.id === u)?.stats.range ?? 1;
    const ranged = units.filter((u) => range(u) >= 2);
    const main = ranged[0] ?? units[0]!;
    const second = units.find((u) => u !== main && ranged.includes(u)) ?? units.find((u) => u !== main)!;
    const tank = units.find((u) => range(u) <= 1 && u !== main && u !== second) ?? units[units.length - 1]!;
    const items = (count: number) => Array.from({ length: count }, () => pick(complete));
    return {
      units,
      carries: [
        { unit: main, items: items(3) },
        { unit: second, items: k % 5 === 0 ? [...items(2), pick(emblems)] : items(3) },
        { unit: tank, items: items(3) },
      ],
      strength: (random() - 0.5) * 1.4,
      popularity: 0.5 + random() * 1.5,
      level,
      reroll: k % 4 === 3,
      variant: { out: units.find((u) => u !== main && u !== second && u !== tank)!, in: pick(champions.filter((c) => !units.includes(c.id) && c.cost >= 3)).id },
    };
  });
  const totalPopularity = archetypes.reduce((s, a) => s + a.popularity, 0);
  const chooseArchetype = () => {
    let r = random() * totalPopularity;
    for (const a of archetypes) if ((r -= a.popularity) <= 0) return a;
    return archetypes[archetypes.length - 1]!;
  };

  // ---------- matches ----------
  const ids = new Map<string, string[]>(players.map((p) => [p.puuid, []]));
  const total = o.matches ?? 600;
  const sorted = [...players];
  for (let m = 0; m < total; m++) {
    const queue = random() < 0.8 ? 'ranked' : 'double_up';
    // Lobby around one anchor player (every player gets games), with neighbours of the ladder (similar tiers).
    const anchor = m % sorted.length;
    const from = Math.max(0, Math.min(sorted.length - 13, anchor - 6));
    const others = sorted.slice(from, from + 13).filter((_, i) => from + i !== anchor).sort(() => random() - 0.5).slice(0, 7);
    const lobby = [sorted[anchor]!, ...others];
    const matchId = `${platform}_${9000000000 + m}`;
    const patch = o.previousPatch && m % 5 === 4 ? o.previousPatch : o.patch;
    const datetime = now - Math.floor((m / total) * 9 * 86_400_000) - Math.floor(random() * 3_600_000);
    const boards = lobby.map((p) => {
      const a = chooseArchetype();
      const units = [...a.units];
      if (random() < 0.3) units[units.indexOf(a.variant.out)] = a.variant.in;
      else if (random() < 0.15) units[Math.floor(random() * units.length)] = pick(champions.filter((c) => !units.includes(c.id))).id;
      const level = Math.max(7, Math.min(10, a.level + (random() < 0.2 ? -1 : random() < 0.12 ? 1 : 0)));
      const placed = units.slice(0, level).map((id) => {
        const carry = a.carries.find((c) => c.unit === id);
        const stars = a.reroll && carry === a.carries[0] ? (random() < 0.7 ? 3 : 2) : random() < 0.75 ? 2 : 1;
        const items = carry ? carry.items.map((i) => (random() < 0.75 ? i : pick(complete))) : random() < 0.3 ? [pick(complete)] : [];
        return { id, stars, items };
      });
      const synergies = computeSynergies(
        placed.map((u) => ({ champion: u.id, items: u.items })),
        lookup
      );
      return { p, level, placed, synergies, score: a.strength + (random() + random() + random() - 1.5) * 1.6 };
    });
    boards.sort((x, y) => y.score - x.score);
    const participants = boards.map((b, i) => ({
      puuid: b.p.puuid,
      riotIdGameName: b.p.gameName,
      riotIdTagline: b.p.tagLine,
      placement: i + 1,
      level: b.level,
      gold_left: Math.floor(random() * 30),
      last_round: 38 - i * 2 - Math.floor(random() * 2),
      players_eliminated: i < 3 ? Math.floor(random() * 3) : 0,
      time_eliminated: 2300 - i * 120,
      total_damage_to_players: Math.floor(160 - i * 15 + random() * 20),
      win: i === 0,
      ...(queue === 'double_up' ? { partner_group_id: 1 + Math.floor(i / 2) } : {}),
      augments: Array.from({ length: 3 }, () => pick(o.augments)),
      companion: { content_ID: 'synthetic', item_ID: 1, skin_ID: 1, species: 'PetSynthetic' },
      traits: b.synergies.map((s) => ({
        name: s.trait,
        num_units: s.count,
        style: s.style ? API_STYLE[s.style] : 0,
        tier_current: s.level + 1,
        tier_total: s.breakpoints.length,
      })),
      units: b.placed.map((u) => ({ character_id: u.id, itemNames: u.items, name: '', rarity: Math.max(0, (cost.get(u.id) ?? 1) - 1), tier: u.stars })),
    }));
    const dto: TftMatchDto = {
      metadata: { data_version: '6', match_id: matchId, participants: participants.map((x) => x.puuid) },
      info: {
        game_datetime: datetime,
        game_length: 2100 + Math.floor(random() * 400),
        game_version: `Linux Version ${patch}.900.1234 (Dec 01 2026/12:00:00) [PUBLIC] <Releases/${patch}>`,
        queue_id: QUEUE_IDS[queue],
        tft_set_number: o.data.set,
        tft_game_type: queue === 'double_up' ? 'pairs' : 'standard',
        tft_set_core_name: o.data.mutator,
        participants,
      },
    };
    write(`${platform}/matches/${matchId}.json`, dto);
    for (const x of participants) ids.get(x.puuid)!.push(matchId);
  }
  // Newest first (matches were generated newest first already).
  for (const [puuid, list] of ids) write(`${platform}/ids/${puuid}.json`, list);

  // ---------- profiles ----------
  write(
    `${platform}/accounts.json`,
    players.map((p) => ({ puuid: p.puuid, gameName: p.gameName, tagLine: p.tagLine }))
  );
  for (const [i, p] of players.entries()) {
    write(`${platform}/summoners/${p.puuid}.json`, { puuid: p.puuid, profileIconId: 1 + (i % 28), revisionDate: now, summonerLevel: 100 + i });
    const entries: TftLeagueEntryDto[] = [
      { puuid: p.puuid, queueType: 'RANKED_TFT', tier: p.tier, rank: APEX.has(p.tier) ? 'I' : ['I', 'II', 'III', 'IV'][i % 4], leaguePoints: p.lp, wins: 30 + (i % 50), losses: 120 + (i % 90) },
      ...(i % 3 === 0 ? [{ puuid: p.puuid, queueType: 'RANKED_TFT_DOUBLE_UP', tier: 'DIAMOND', rank: 'II', leaguePoints: 40, wins: 12, losses: 30 }] : []),
      ...(i % 4 === 0 ? [{ puuid: p.puuid, queueType: 'RANKED_TFT_TURBO', ratedTier: 'PURPLE', ratedRating: 3100 + i, wins: 20, losses: 25 }] : []),
    ];
    write(`${platform}/by-puuid/${p.puuid}.json`, entries);
  }
  // One player in game (live game of the profile).
  const live = players[0]!;
  write(`${platform}/active/${live.puuid}.json`, {
    gameId: 1,
    gameType: 'MATCHED',
    gameStartTime: now - 12 * 60_000,
    gameLength: 720,
    gameMode: 'TFT',
    platformId: platform,
    gameQueueConfigId: 1100,
    mapId: 22,
    bannedChampions: [],
    observers: { encryptionKey: 'synthetic' },
    participants: players.slice(0, 8).map((p) => ({ puuid: p.puuid, riotId: `${p.gameName}#${p.tagLine}`, teamId: 0, championId: 0, profileIconId: 1, spell1Id: 0, spell2Id: 0, gameCustomizationObjects: [] })),
  });

  const meta: FixtureMeta = {
    synthetic: true,
    set: o.data.set,
    patch: o.patch,
    previousPatch: o.previousPatch,
    generatedAt: new Date(now).toISOString(),
    platforms: [platform],
    matches: total,
  };
  write('meta.json', meta);
  return meta;
}
