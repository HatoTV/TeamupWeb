// Figures of the TFT guide: the only source of its numbers (source: docs/refonte/guide-tft-v2/tft-guide-data.json).
// At a new set or balance patch, update this file and `verifiedOn`; until then the guide says its figures are being updated
// as soon as the site's current set differs from `set`.

export interface ShopLevel {
  level: number;
  /** XP needed for the next level (null at the maximum). */
  xpToNext: number | null;
  /** Chance (%) of each cost, 1 to 5 gold, per shop slot. */
  odds: readonly [number, number, number, number, number];
}
export interface PoolTier {
  cost: number;
  /** Copies of each champion in the shared pool. */
  copies: number;
  champions: number;
  /** Champions locked at the start of a game. */
  locked: number;
}
export interface StageDamage {
  stage: number;
  /** Fixed damage of a loss. */
  base: number;
  /** Fixed damage + enemy units alive, typical loss (null: not measured). */
  typicalLoss: number | null;
}
export interface PaceRow {
  round: string;
  /** Mean level and median health (null: the median player is eliminated). */
  top4: { level: number; health: number | null };
  bottom4: { level: number; health: number | null };
}

/** Kinds of round, named after their picture in assets/img/tft/guide. */
export type RoundKind = 'encounter' | 'minions' | 'combat' | 'augment' | 'carousel' | 'krugs' | 'wolves' | 'raptors' | 'dragon' | 'elder';

/** Stages 2 and later: seven rounds, an augment in place of one of the first three fights, and monsters at the end. */
const stage = (monsters: RoundKind, augment?: number): readonly RoundKind[] =>
  (['combat', 'combat', 'combat', 'carousel', 'combat', 'combat', monsters] as RoundKind[]).map((kind, i) => (i + 1 === augment ? 'augment' : kind));

export const TFT_GUIDE = {
  set: 19,
  patch: '19.2',
  verifiedOn: '2027-01-01',
  levels: [
    { level: 2, xpToNext: 2, odds: [100, 0, 0, 0, 0] },
    { level: 3, xpToNext: 6, odds: [75, 25, 0, 0, 0] },
    { level: 4, xpToNext: 10, odds: [55, 30, 15, 0, 0] },
    { level: 5, xpToNext: 20, odds: [45, 33, 20, 2, 0] },
    { level: 6, xpToNext: 36, odds: [30, 40, 25, 5, 0] },
    { level: 7, xpToNext: 60, odds: [16, 30, 43, 10, 1] },
    { level: 8, xpToNext: 68, odds: [15, 20, 32, 30, 3] },
    { level: 9, xpToNext: 68, odds: [10, 17, 25, 33, 15] },
    { level: 10, xpToNext: null, odds: [5, 10, 20, 40, 25] },
  ] as readonly ShopLevel[],
  /** Rounds of each stage, the last row being stage 6 and later (game files: set_19/content/rounds/da_stage_*.json). */
  rounds: [['encounter', 'minions', 'minions', 'minions'], stage('krugs', 1), stage('wolves', 2), stage('raptors', 2), stage('dragon'), stage('elder')] as readonly (readonly RoundKind[])[],
  /** Champions whose shop picture illustrates a cost (tools/tft-static/guide-images.mjs). */
  costArt: { 1: 'elise', 2: 'annie', 3: 'ekko', 4: 'ahri', 5: 'missfortune', 7: 'baronnashor' } as Readonly<Record<number, string>>,
  shopExample: [
    { name: 'Elise', art: 'elise', cost: 1 },
    { name: 'Lux', art: 'lux', cost: 2 },
    { name: 'Ekko', art: 'ekko', cost: 3 },
    { name: 'Garen', art: 'garen', cost: 4 },
    { name: 'Ahri', art: 'ahri', cost: 4 },
  ],
  pool: [
    { cost: 1, copies: 30, champions: 15, locked: 1 },
    { cost: 2, copies: 25, champions: 18, locked: 5 },
    { cost: 3, copies: 18, champions: 16, locked: 2 },
    { cost: 4, copies: 10, champions: 22, locked: 9 },
    { cost: 5, copies: 9, champions: 19, locked: 11 },
    { cost: 7, copies: 9, champions: 4, locked: 4 },
  ] as readonly PoolTier[],
  damage: [
    { stage: 1, base: 0, typicalLoss: null },
    { stage: 2, base: 2, typicalLoss: 5 },
    { stage: 3, base: 6, typicalLoss: 10 },
    { stage: 4, base: 7, typicalLoss: 11 },
    { stage: 5, base: 10, typicalLoss: 14 },
    { stage: 6, base: 12, typicalLoss: 16 },
    { stage: 7, base: 17, typicalLoss: null },
  ] as readonly StageDamage[],
  /** Fights against players in a stage (X-1 to X-3, X-5, X-6). */
  fightsPerStage: 5,
  /** Top 4 rate (%) by health left. */
  top4RateByHealth: [
    { from: 80, to: 100, afterStage3: 76, afterStage4: 98 },
    { from: 60, to: 79, afterStage3: 53, afterStage4: 90 },
    { from: 40, to: 59, afterStage3: 37, afterStage4: 69 },
    { from: 20, to: 39, afterStage3: 24, afterStage4: 42 },
    { from: 1, to: 19, afterStage3: null, afterStage4: 16 },
  ] as ReadonlyArray<{ from: number; to: number; afterStage3: number | null; afterStage4: number }>,
  /** Ranked games behind `top4RateByHealth`. */
  top4Samples: { afterStage3: 3027, afterStage4: 2478 },
  pace: [
    { round: '2-1', top4: { level: 3.7, health: 96 }, bottom4: { level: 3.6, health: 95 } },
    { round: '2-5', top4: { level: 4.6, health: 90 }, bottom4: { level: 4.6, health: 86 } },
    { round: '3-2', top4: { level: 5.9, health: 79 }, bottom4: { level: 5.7, health: 68 } },
    { round: '3-5', top4: { level: 6.4, health: 72 }, bottom4: { level: 6.2, health: 56 } },
    { round: '4-1', top4: { level: 7.0, health: 64 }, bottom4: { level: 6.9, health: 41 } },
    { round: '4-5', top4: { level: 7.4, health: 50 }, bottom4: { level: 7.3, health: 19 } },
    { round: '5-1', top4: { level: 7.9, health: 39 }, bottom4: { level: 7.8, health: null } },
  ] as readonly PaceRow[],
  /** Bonus gold from a streak of `from` wins or losses. */
  streakGold: [
    { from: 3, gold: 1 },
    { from: 5, gold: 2 },
    { from: 6, gold: 3 },
  ],
  /** Chance (%) of the third copy when two are owned. TeamUpp estimate, no unlocked champion; `taken`: copies held by others. */
  findThirdCopy: [
    { cost: 3, level: 7, taken: 0, gold20: 76, gold30: 88, gold50: 97 },
    { cost: 4, level: 7, taken: 0, gold20: 26, gold30: 37, gold50: 54 },
    { cost: 4, level: 8, taken: 0, gold20: 61, gold30: 76, gold50: 90 },
    { cost: 4, level: 8, taken: 4, gold20: 38, gold30: 52, gold50: 70 },
  ],
  /** Gold for an even chance to go from 2 to 3 stars, at the advised level, uncontested (MetaBot.gg). */
  threeStarGold: [
    { cost: 1, level: 5, gold: 86 },
    { cost: 2, level: 6, gold: 94 },
    { cost: 3, level: 7, gold: 106 },
    { cost: 4, level: 8, gold: 244 },
  ],
  /** Games with a five-loss streak in stage 2 (MetaBot.gg, Sets 18 and 19): share (%) finishing top 4 and last. */
  lossStreak: { top4: 44, last: 21 },
  /** An unlocked champion nobody in your team holds appears less and less, down to this share (%) of its normal rate. */
  unlockedFloor: 20,
  sources: {
    odds: 'https://www.metatft.com/tables/shop-odds',
    rounds: 'https://www.metatft.com/tables/stage-loot',
    system: 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/',
    tables: 'https://tftacademy.com/tools/tables',
    damage: 'https://www.littlebuddybot.com/en/player-damage/',
    measured: 'https://metabot.gg/en/TFT/guides/tft-player-damage-per-stage',
    pace: 'https://metabot.gg/en/TFT/guides/tft-when-to-roll-vs-level-up-shop-odds',
  },
} as const;

/** Advised level to look for a champion: its price + 4. */
export const advisedLevel = (cost: number) => cost + 4;

/** Shop slots seen with an amount of gold (a reroll costs 2 gold and shows 5 slots). */
export const slotsSeen = (gold: number) => Math.floor(gold / 2) * 5;

/** Mean number of champions of a cost (1 to 5) seen with `gold` at `level`. */
export function championsSeen(cost: number, level: number, gold: number): number {
  const odds = TFT_GUIDE.levels.find((l) => l.level === level)?.odds[cost - 1] ?? 0;
  return (slotsSeen(gold) * odds) / 100;
}
