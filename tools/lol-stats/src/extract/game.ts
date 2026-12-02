import type { SampledTier } from '../config.ts';
import { isGameInPatch } from '../patch.ts';
import { RANKED_SOLO_QUEUE_ID, type MatchDto, type ParticipantDto, type TimelineDto, type TimelineEventDto } from '../riot/api.ts';
import type { ItemCatalog } from './items.ts';
import { extractTimeline, gameStats, type CalcMatch, type RawTimeline } from '../../../../src/app/LeagueOfLegends/profile/progression/progression-calc.ts';
import type { StatKey } from '../../../../src/app/LeagueOfLegends/profile/progression/role-stats.config.ts';
import { itemPhases, purchaseOrder } from './purchases.ts';
import { skillOrder } from './skills.ts';

export const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Compact record of one participant (the raw match JSON is never stored).
 * Runes: [primaryStyle, keystone, p1, p2, p3, subStyle, s1, s2, offense, flex, defense].
 */
export interface ParticipantRecord {
  champion: number;
  role: Role;
  win: boolean;
  puuid: string;
  riotId: string;
  /** Lane opponent's champion (same role, other team), or null. */
  opponent: number | null;
  /** Teammates' champions by role (self excluded). */
  mates: Partial<Record<Role, number>>;
  runes: number[];
  /** Summoner spells as an unordered pair (smaller id first). */
  spells: [number, number];
  start: number[];
  firstBuy: number[];
  firstBuyT: number | null;
  majors: Array<[number, number]>;
  boots: [number, number] | null;
  fullBuild: number[];
  /** Slots 1–4 for levels 1 to 18, e.g. "131213…". */
  skills: string;
  /**
   * Gold lead over the lane opponent at 15:00 (own totalGold − opponent's, negative when behind). Absent without
   * timeline frames (sampled bands, records before 2026-11-17).
   */
  goldDiff15?: number;
  /** Ranked tier of the player when he is in the collected player list (absent in records before 2026-11-15). */
  tier?: SampledTier;
  /** End-of-game performance (records from 2026-12-02): reference values of the player profiles (aggregate/norms.ts). */
  perf?: PerfRecord;
  /**
   * Stats of the Progression tab (records from 2026-12-03), same formulas as the site (progression-calc.ts); timeline
   * stats only when the timeline was downloaded. References: aggregate/role-refs.ts.
   */
  rs?: Partial<Record<StatKey, number>>;
}

/** Totals of one participant: cs, champion damage, vision score, gold, kills, deaths, assists, team kills, objective damage. */
export interface PerfRecord {
  cs: number;
  dmg: number;
  vis: number;
  gold: number;
  k: number;
  d: number;
  a: number;
  tk: number;
  obj: number;
}

/** Performance totals of a participant, or undefined when the match has no such fields. */
export function perfOf(p: ParticipantDto, teamKills: number): PerfRecord | undefined {
  if (p.kills === undefined || p.totalDamageDealtToChampions === undefined) return undefined;
  return {
    cs: (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0),
    dmg: p.totalDamageDealtToChampions,
    vis: p.visionScore ?? 0,
    gold: p.goldEarned ?? 0,
    k: p.kills,
    d: p.deaths ?? 0,
    a: p.assists ?? 0,
    tk: teamKills,
    obj: p.damageDealtToObjectives ?? 0,
  };
}

export interface GameRecord {
  id: string;
  platform: string;
  patch: string;
  /** Tier of the sampled player(s) who led us to this game (the lowest one when several are known). */
  tier: SampledTier;
  durationS: number;
  /** Banned champions of the game, counted once per game. */
  bans: number[];
  participants: ParticipantRecord[];
}

export interface ExtractOptions {
  /** Patches kept (current and previous); the record gets the game's own patch. */
  patches: readonly string[];
  platform: string;
  tier: SampledTier;
  catalog: ItemCatalog;
  minDurationS: number;
  /** Tier of a collected player. */
  tierOf?: (puuid: string) => SampledTier | undefined;
}

export type SkipReason = 'queue' | 'patch' | 'short' | 'positions';

function runesOf(p: ParticipantDto): number[] {
  const primary = p.perks.styles.find((s) => s.description === 'primaryStyle');
  const sub = p.perks.styles.find((s) => s.description === 'subStyle');
  const { offense, flex, defense } = p.perks.statPerks;
  return [
    primary?.style ?? 0,
    ...(primary?.selections ?? []).slice(0, 4).map((s) => s.perk),
    sub?.style ?? 0,
    ...(sub?.selections ?? []).slice(0, 2).map((s) => s.perk),
    offense,
    flex,
    defense,
  ];
}

/** Returns the compact game, or the reason it is ignored. */
export function extractGame(match: MatchDto, timeline: TimelineDto, options: ExtractOptions): GameRecord | SkipReason {
  const { info } = match;
  if (info.queueId !== RANKED_SOLO_QUEUE_ID) return 'queue';
  const patch = options.patches.find((p) => isGameInPatch(info.gameVersion, p));
  if (!patch) return 'patch';
  if (info.gameDuration < options.minDurationS || info.participants.some((p) => p.gameEndedInEarlySurrender)) return 'short';
  const positioned = info.participants.filter((p) => (ROLES as readonly string[]).includes(p.teamPosition));
  if (positioned.length !== 10) return 'positions';

  const gold15 = goldAt15(timeline);
  const events: TimelineEventDto[] = timeline.info.frames.flatMap((f) => f.events).sort((a, b) => a.timestamp - b.timestamp);

  const calc = calcMatchOf(match);
  const extract = timeline.info.frames.length ? extractTimeline(timeline as RawTimeline, match.metadata.matchId) : null;

  const teamKills = new Map<number, number>();
  for (const p of info.participants) teamKills.set(p.teamId, (teamKills.get(p.teamId) ?? 0) + (p.kills ?? 0));

  const participants = info.participants.map((p): ParticipantRecord => {
    const perf = perfOf(p, teamKills.get(p.teamId) ?? 0);
    const role = p.teamPosition as Role;
    const opponent = info.participants.find((o) => o.teamId !== p.teamId && o.teamPosition === role);
    const mates: Partial<Record<Role, number>> = {};
    for (const m of info.participants) if (m.teamId === p.teamId && m.participantId !== p.participantId) mates[m.teamPosition as Role] = m.championId;
    const phases = itemPhases(purchaseOrder(events, p.participantId), options.catalog);
    const spells = [p.summoner1Id, p.summoner2Id].sort((a, b) => a - b) as [number, number];
    return {
      champion: p.championId,
      role,
      win: p.win,
      puuid: p.puuid,
      riotId: p.riotIdGameName ? `${p.riotIdGameName}#${p.riotIdTagline ?? ''}` : '',
      opponent: opponent?.championId ?? null,
      mates,
      runes: runesOf(p),
      spells,
      start: phases.start,
      firstBuy: phases.firstBuy,
      firstBuyT: phases.firstBuyT,
      majors: phases.majors,
      boots: phases.boots,
      fullBuild: phases.fullBuild,
      skills: skillOrder(events, p.participantId),
      ...goldDiffOf(gold15, p.participantId, opponent?.participantId),
      ...(tierOfPlayer(options, p.puuid) ? { tier: tierOfPlayer(options, p.puuid) } : {}),
      ...(perf ? { perf } : {}),
      ...(perf ? roleStatsOf(calc, extract, p.puuid) : {}),
    };
  });

  const bans = [...new Set(info.teams.flatMap((t) => t.bans.map((b) => b.championId)).filter((id) => id > 0))];

  return {
    id: match.metadata.matchId,
    platform: options.platform,
    patch,
    tier: options.tier,
    durationS: info.gameDuration,
    bans,
    participants,
  };
}

const EPIC = ['dragon', 'baron', 'riftHerald', 'horde', 'atakhan'];
const opt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Same compact shape as the site's matches (worker/riot/lol-compact.js, format 2), for the shared formulas. */
export function calcMatchOf(match: MatchDto): CalcMatch {
  const { info } = match;
  return {
    id: match.metadata.matchId,
    queue: info.queueId,
    start: info.gameCreation,
    duration: info.gameDuration,
    remake: info.participants.some((p) => p.gameEndedInEarlySurrender),
    cv: 2,
    teams: info.teams.map((t) => {
      const present = EPIC.filter((k) => typeof t.objectives?.[k]?.kills === 'number');
      return {
        id: t.teamId,
        win: t.win,
        kills: t.objectives?.['champion']?.kills ?? 0,
        epic: present.length ? present.reduce((s, k) => s + t.objectives![k]!.kills, 0) : undefined,
      };
    }),
    players: info.participants.map((p) => ({
      puuid: p.puuid,
      pid: p.participantId,
      team: p.teamId,
      champ: p.championId,
      pos: p.teamPosition ?? '',
      role: p.teamPosition ?? '',
      k: p.kills ?? 0,
      d: p.deaths ?? 0,
      a: p.assists ?? 0,
      cs: (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0),
      gold: p.goldEarned ?? 0,
      dmg: p.totalDamageDealtToChampions ?? 0,
      vision: p.visionScore ?? 0,
      bld: opt(p.damageDealtToBuildings),
      cw: opt(p.detectorWardsPlaced),
      wk: opt(p.wardsKilled),
      win: p.win,
    })),
  };
}

/** `{ rs }`: the participant's Progression stats, rounded (records stay small), or {} without performance fields. */
function roleStatsOf(calc: CalcMatch, extract: ReturnType<typeof extractTimeline>, puuid: string): { rs?: Partial<Record<StatKey, number>> } {
  const p = calc.players.find((x) => x.puuid === puuid);
  if (!p) return {};
  const s = gameStats(calc, extract, puuid);
  if (!s) return {};
  const rs = Object.fromEntries(Object.entries(s.stats).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
  return Object.keys(rs).length ? { rs } : {};
}

/** Snapshot of the minute 15 (within 30 s), as participantId → totalGold; null without such a frame. */
export function goldAt15(timeline: TimelineDto): Map<number, number> | null {
  const frame = timeline.info.frames.find((f) => Math.abs(f.timestamp - GOLD_DIFF_AT_MS) <= 30_000 && f.participantFrames);
  if (!frame?.participantFrames) return null;
  return new Map(Object.values(frame.participantFrames).map((pf) => [pf.participantId, pf.totalGold]));
}

const GOLD_DIFF_AT_MS = 15 * 60_000;

/** `{ goldDiff15 }`: gold of the participant minus his lane opponent's at 15:00, or {} when unknown. */
function goldDiffOf(gold: Map<number, number> | null, self: number, opponent: number | undefined): { goldDiff15?: number } {
  const own = gold?.get(self);
  const other = opponent === undefined ? undefined : gold?.get(opponent);
  return own === undefined || other === undefined ? {} : { goldDiff15: own - other };
}

const tierOfPlayer = (options: ExtractOptions, puuid: string) => (puuid ? options.tierOf?.(puuid) : undefined);
