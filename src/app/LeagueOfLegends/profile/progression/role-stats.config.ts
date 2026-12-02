// Stats of the « Progression » tab and of the overview radar: ONE typed configuration read by the site
// (profile page), the Worker (worker/riot/lol-progression.js) and the reference aggregates (tools/lol-stats).
// No import on purpose: this file is loaded as is by Node (type stripping) and by the Worker bundler.
//
// Sources (match-v5): `p` = participant, `min` = info.gameDuration / 60, TL = match-v5 timeline, frames[n] = minute n.
// The formulas themselves are in progression-calc.ts (STAT_FORMULAS), one function per key below.
// `challenges` is never the main source (its presence is not guaranteed); documented fallback only.

export type LolRole = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
export const LOL_ROLES: readonly LolRole[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

export type StatKey =
  | 'csPerMin'
  | 'gold15'
  | 'dmgPerMin'
  | 'dmgShare'
  | 'kp'
  | 'deaths'
  | 'buildingsPerMin'
  | 'soloKills'
  | 'ka15'
  | 'epicShare'
  | 'visionPerMin'
  | 'cs10'
  | 'goldPerMin'
  | 'ctrlWards'
  | 'wardsKilled'
  | 'deaths15';

export const STAT_KEYS: readonly StatKey[] = [
  'csPerMin',
  'gold15',
  'dmgPerMin',
  'dmgShare',
  'kp',
  'deaths',
  'buildingsPerMin',
  'soloKills',
  'ka15',
  'epicShare',
  'visionPerMin',
  'cs10',
  'goldPerMin',
  'ctrlWards',
  'wardsKilled',
  'deaths15',
];

export interface StatDef {
  label: { fr: string; en: string };
  /** Short description under the label (table). */
  description: { fr: string; en: string };
  /** « ↓ »: lower is better (percentile inverted, priorities and gaps read the other way). */
  lowerIsBetter: boolean;
  /** `timeline`: needs the match-v5 timeline (one more call per game). */
  source: 'match' | 'timeline';
  /** Display: decimals, or a percentage (value 0–1) with decimals. */
  format: { digits: number; percent?: boolean };
  /** Formula, as documented in docs/teamupp-maj-progression/docs/refonte/PROMPT_PROFIL_PROGRESSION.md § 2. */
  formula: string;
}

export const STATS: Record<StatKey, StatDef> = {
  csPerMin: {
    label: { fr: 'CS / min', en: 'CS / min' },
    description: { fr: 'Sbires et monstres tués par minute.', en: 'Minions and monsters killed per minute.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 1 },
    formula: '(p.totalMinionsKilled + p.neutralMinionsKilled) / min',
  },
  gold15: {
    label: { fr: 'Or à 15 min', en: 'Gold at 15 min' },
    description: { fr: 'Or total à la 15e minute (chronologie).', en: 'Total gold at minute 15 (timeline).' },
    lowerIsBetter: false,
    source: 'timeline',
    format: { digits: 0 },
    formula: 'TL frames[15].participantFrames[id].totalGold',
  },
  dmgPerMin: {
    label: { fr: 'Dégâts / min', en: 'Damage / min' },
    description: { fr: 'Dégâts infligés aux champions par minute.', en: 'Damage dealt to champions per minute.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 0 },
    formula: 'p.totalDamageDealtToChampions / min',
  },
  dmgShare: {
    label: { fr: 'Part des dégâts', en: 'Damage share' },
    description: { fr: 'Part des dégâts aux champions de ton équipe.', en: "Share of your team's damage to champions." },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 1, percent: true },
    formula: 'p.totalDamageDealtToChampions / sum of the team',
  },
  kp: {
    label: { fr: 'Participation aux kills', en: 'Kill participation' },
    description: { fr: '(Kills + assistances) / kills de ton équipe.', en: "(Kills + assists) / your team's kills." },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 0, percent: true },
    formula: '(p.kills + p.assists) / team kills (game ignored when the team has 0 kill)',
  },
  deaths: {
    label: { fr: 'Morts / partie', en: 'Deaths / game' },
    description: { fr: 'Moins = mieux.', en: 'Lower is better.' },
    lowerIsBetter: true,
    source: 'match',
    format: { digits: 1 },
    formula: 'p.deaths',
  },
  buildingsPerMin: {
    label: { fr: 'Dégâts aux bâtiments / min', en: 'Building damage / min' },
    description: { fr: 'Dégâts aux tourelles et inhibiteurs par minute.', en: 'Damage to turrets and inhibitors per minute.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 0 },
    formula: 'p.damageDealtToBuildings / min',
  },
  soloKills: {
    label: { fr: 'Kills en solo / partie', en: 'Solo kills / game' },
    description: { fr: 'Kills sans aucune assistance (chronologie).', en: 'Kills without any assist (timeline).' },
    lowerIsBetter: false,
    source: 'timeline',
    format: { digits: 1 },
    formula: 'TL CHAMPION_KILL where killerId = player and no assistingParticipantIds',
  },
  ka15: {
    label: { fr: 'Kills + assistances avant 15 min', en: 'Kills + assists before 15 min' },
    description: { fr: 'Kills et assistances avant 15:00 (chronologie).', en: 'Kills and assists before 15:00 (timeline).' },
    lowerIsBetter: false,
    source: 'timeline',
    format: { digits: 1 },
    formula: 'TL CHAMPION_KILL with timestamp < 900000 where the player is killer or assistant',
  },
  epicShare: {
    label: { fr: 'Part des objectifs épiques', en: 'Epic objective share' },
    description: { fr: 'Dragons, barons, hérauts, larves et Atakhan pris par ton équipe.', en: 'Dragons, barons, heralds, grubs and Atakhan taken by your team.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 0, percent: true },
    formula: 'team kills of dragon, baron, riftHerald, horde (and atakhan) / both teams',
  },
  visionPerMin: {
    label: { fr: 'Vision / min', en: 'Vision / min' },
    description: { fr: 'Score de vision par minute.', en: 'Vision score per minute.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 2 },
    formula: 'p.visionScore / min',
  },
  cs10: {
    label: { fr: 'CS à 10 min', en: 'CS at 10 min' },
    description: { fr: 'Sbires et monstres à la 10e minute (chronologie).', en: 'Minions and monsters at minute 10 (timeline).' },
    lowerIsBetter: false,
    source: 'timeline',
    format: { digits: 1 },
    formula: 'TL frames[10]: minionsKilled + jungleMinionsKilled',
  },
  goldPerMin: {
    label: { fr: 'Or / min', en: 'Gold / min' },
    description: { fr: 'Or gagné par minute.', en: 'Gold earned per minute.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 0 },
    formula: 'p.goldEarned / min',
  },
  ctrlWards: {
    label: { fr: 'Balises de contrôle / partie', en: 'Control wards / game' },
    description: { fr: 'Balises de contrôle posées.', en: 'Control wards placed.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 1 },
    formula: 'p.detectorWardsPlaced',
  },
  wardsKilled: {
    label: { fr: 'Balises détruites / partie', en: 'Wards destroyed / game' },
    description: { fr: 'Balises adverses détruites.', en: 'Enemy wards destroyed.' },
    lowerIsBetter: false,
    source: 'match',
    format: { digits: 1 },
    formula: 'p.wardsKilled',
  },
  deaths15: {
    label: { fr: 'Morts avant 15 min', en: 'Deaths before 15 min' },
    description: { fr: 'Morts avant 15:00 (chronologie).', en: 'Deaths before 15:00 (timeline).' },
    lowerIsBetter: true,
    source: 'timeline',
    format: { digits: 1 },
    formula: 'TL CHAMPION_KILL with timestamp < 900000 where victimId = player',
  },
};

/** Weight: 3 = essential, 2 = important. */
export interface RoleStat {
  stat: StatKey;
  weight: 2 | 3;
}

/** The 6 key stats of each role, in display order (radar axes, table rows; the first 4 feed the trend chart). */
export const ROLE_STATS: Record<LolRole, readonly RoleStat[]> = {
  MIDDLE: [
    { stat: 'csPerMin', weight: 3 },
    { stat: 'gold15', weight: 2 },
    { stat: 'dmgPerMin', weight: 3 },
    { stat: 'dmgShare', weight: 2 },
    { stat: 'kp', weight: 2 },
    { stat: 'deaths', weight: 3 },
  ],
  TOP: [
    { stat: 'csPerMin', weight: 3 },
    { stat: 'gold15', weight: 2 },
    { stat: 'dmgPerMin', weight: 2 },
    { stat: 'buildingsPerMin', weight: 2 },
    { stat: 'soloKills', weight: 2 },
    { stat: 'deaths', weight: 3 },
  ],
  JUNGLE: [
    { stat: 'kp', weight: 3 },
    { stat: 'ka15', weight: 3 },
    { stat: 'epicShare', weight: 3 },
    { stat: 'visionPerMin', weight: 2 },
    { stat: 'csPerMin', weight: 2 },
    { stat: 'deaths', weight: 2 },
  ],
  BOTTOM: [
    { stat: 'csPerMin', weight: 3 },
    { stat: 'cs10', weight: 2 },
    { stat: 'dmgPerMin', weight: 3 },
    { stat: 'dmgShare', weight: 2 },
    { stat: 'goldPerMin', weight: 2 },
    { stat: 'deaths', weight: 3 },
  ],
  UTILITY: [
    { stat: 'visionPerMin', weight: 3 },
    { stat: 'ctrlWards', weight: 2 },
    { stat: 'wardsKilled', weight: 2 },
    { stat: 'kp', weight: 3 },
    { stat: 'ka15', weight: 2 },
    { stat: 'deaths', weight: 3 },
  ],
};

/** Stats published in the references (role stats + the lane block's deaths before 15 min). */
export function referenceStats(role: LolRole): StatKey[] {
  return [...ROLE_STATS[role].map((s) => s.stat), 'deaths15'];
}

/**
 * TeamUpp guide of a stat (« 3 priorities » cards), path without language. Role overrides first. Configurable:
 * CS → Wave management, lane stats → Laning, jungle stats → Jungle.
 */
export const GUIDE_LINKS: { byStat: Partial<Record<StatKey, string>>; byRole: Partial<Record<LolRole, Partial<Record<StatKey, string>>>> } = {
  byStat: {
    csPerMin: '/lol/wavemanagement',
    cs10: '/lol/wavemanagement',
    gold15: '/lol/laning',
    soloKills: '/lol/laning',
    deaths15: '/lol/laning',
    ka15: '/lol/laning',
    epicShare: '/lol/jungle',
  },
  byRole: {
    JUNGLE: { ka15: '/lol/jungle', kp: '/lol/jungle', csPerMin: '/lol/jungle', visionPerMin: '/lol/jungle' },
  },
};

export function guideFor(stat: StatKey, role: LolRole): string | null {
  return GUIDE_LINKS.byRole[role]?.[stat] ?? GUIDE_LINKS.byStat[stat] ?? null;
}

/** Tunable settings of the tab and of the references. */
export const PROGRESSION_SETTINGS = {
  /** Below this number of games in the role: « indicative figures » banner. */
  indicativeGames: 10,
  /** Periods of the tab (last N games of the queue, or the cached season). */
  periods: [20, 50, 'season'] as const,
  /** Season: timelines downloaded per tab opening at most; beyond, the computation uses the cached ones. */
  seasonTimelineCap: 60,
  /** Season: games read at most (newest first). */
  seasonGamesCap: 300,
  /** Lane opponents listed from this number of games. */
  minMatchupGames: 5,
  /** Constance: a cell under this number of games is hidden. */
  minCellGames: 5,
  /** Sessions: games less than 30 min apart. */
  sessionGapMs: 30 * 60_000,
  /** « New » badge of the tab until this date (30 days after the launch). */
  newBadgeUntil: '2027-01-01',
  /** References: minimum games of a player in a role to enter the population. */
  minPlayerGames: 10,
} as const;

/** TODO(later, types only): player builds vs TeamUpp builds, personal goals (localStorage), skillshot accuracy
 * (`challenges.skillshotsHit` / `skillshotsDodged` once confirmed), lol-challenges-v1. Not developed. */
export interface ProgressionLater {
  builds?: { keystone: number; firstItem: number; teamuppKeystone: number | null; teamuppFirstItem: number | null };
  goals?: Array<{ stat: StatKey; target: number; createdAt: number }>;
  skillshots?: { hit: number; dodged: number };
  challenges?: Record<string, number>;
}
