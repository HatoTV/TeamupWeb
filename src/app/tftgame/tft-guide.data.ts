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
  /** Fixed damage + enemy units alive, typical loss measured by MetaBot.gg, for the health budget only (null: not measured). */
  typicalLoss: number | null;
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
  /** Bonus gold from a streak of `from` wins or losses. */
  streakGold: [
    { from: 3, gold: 1 },
    { from: 5, gold: 2 },
    { from: 6, gold: 3 },
  ],
  /** An unlocked champion nobody in your team holds appears less and less, down to this share (%) of its normal rate. */
  unlockedFloor: 20,
  sources: {
    odds: 'https://www.metatft.com/tables/shop-odds',
    rounds: 'https://www.metatft.com/tables/stage-loot',
    system: 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/',
    tables: 'https://tftacademy.com/tools/tables',
    damage: 'https://www.littlebuddybot.com/en/player-damage/',
    measured: 'https://metabot.gg/en/TFT/guides/tft-player-damage-per-stage',
  },
} as const;

/** Advised level to look for a champion: its price + 4. */
export const advisedLevel = (cost: number) => cost + 4;
