import { z } from 'zod';

// Riot TFT API responses, from the official documentation (developer.riotgames.com: tft-match-v1 MatchDto,
// ParticipantDto, UnitDto, TraitDto; tft-league-v1 LeagueListDTO / LeagueItemDTO / LeagueEntryDTO;
// tft-summoner-v1 SummonerDTO; spectator-tft-v5 CurrentGameInfo). A field whose presence the documentation does not
// guarantee is optional. Unknown fields are kept (passthrough): Riot adds fields without notice.
// A response that does not pass is logged and ignored by the data source (never a crash of the collection).

export const traitSchema = z
  .object({
    name: z.string(),
    num_units: z.number().int(),
    style: z.number().int().optional(),
    tier_current: z.number().int(),
    tier_total: z.number().int().optional(),
  })
  .passthrough();

export const unitSchema = z
  .object({
    character_id: z.string(),
    itemNames: z.array(z.string()).optional(),
    items: z.array(z.number()).optional(),
    name: z.string(),
    rarity: z.number().int(),
    tier: z.number().int(),
    chosen: z.string().optional(),
  })
  .passthrough();

export const participantSchema = z
  .object({
    puuid: z.string(),
    placement: z.number().int().min(1).max(8),
    level: z.number().int(),
    gold_left: z.number().int(),
    last_round: z.number().int(),
    players_eliminated: z.number().int(),
    time_eliminated: z.number(),
    total_damage_to_players: z.number().int(),
    traits: z.array(traitSchema),
    units: z.array(unitSchema),
    augments: z.array(z.string()).optional(),
    riotIdGameName: z.string().optional(),
    riotIdTagline: z.string().optional(),
    win: z.boolean().optional(),
    partner_group_id: z.number().int().optional(),
    companion: z.object({ content_ID: z.string(), item_ID: z.number(), skin_ID: z.number(), species: z.string() }).passthrough().optional(),
  })
  .passthrough();

export const matchSchema = z
  .object({
    metadata: z.object({ data_version: z.string(), match_id: z.string(), participants: z.array(z.string()) }).passthrough(),
    info: z
      .object({
        game_datetime: z.number(),
        game_length: z.number(),
        game_version: z.string(),
        queue_id: z.number().int(),
        queueId: z.number().int().optional(),
        tft_set_number: z.number().int(),
        tft_game_type: z.string().optional(),
        tft_set_core_name: z.string().optional(),
        participants: z.array(participantSchema),
      })
      .passthrough(),
  })
  .passthrough();

export const leagueItemSchema = z
  .object({
    puuid: z.string(),
    leaguePoints: z.number().int(),
    rank: z.string(),
    wins: z.number().int(),
    losses: z.number().int(),
  })
  .passthrough();

export const leagueListSchema = z
  .object({
    tier: z.string(),
    entries: z.array(leagueItemSchema),
    leagueId: z.string().optional(),
    name: z.string().optional(),
    queue: z.string().optional(),
  })
  .passthrough();

export const leagueEntrySchema = z
  .object({
    puuid: z.string(),
    queueType: z.string(),
    wins: z.number().int(),
    losses: z.number().int(),
    tier: z.string().optional(),
    rank: z.string().optional(),
    leaguePoints: z.number().int().optional(),
    leagueId: z.string().optional(),
    ratedTier: z.string().optional(),
    ratedRating: z.number().int().optional(),
    hotStreak: z.boolean().optional(),
    veteran: z.boolean().optional(),
    freshBlood: z.boolean().optional(),
    inactive: z.boolean().optional(),
  })
  .passthrough();

export const summonerSchema = z
  .object({
    puuid: z.string(),
    profileIconId: z.number().int(),
    revisionDate: z.number(),
    summonerLevel: z.number().int(),
  })
  .passthrough();

export const accountSchema = z.object({ puuid: z.string(), gameName: z.string().optional(), tagLine: z.string().optional() }).passthrough();

export const activeGameSchema = z
  .object({
    gameId: z.number(),
    gameType: z.string(),
    gameStartTime: z.number(),
    gameLength: z.number(),
    gameMode: z.string(),
    platformId: z.string(),
    gameQueueConfigId: z.number().optional(),
    participants: z.array(z.object({ puuid: z.string().nullable().optional(), riotId: z.string().optional(), teamId: z.number() }).passthrough()),
  })
  .passthrough();

export type TftMatchDto = z.infer<typeof matchSchema>;
export type TftParticipantDto = z.infer<typeof participantSchema>;
export type TftLeagueListDto = z.infer<typeof leagueListSchema>;
export type TftLeagueEntryDto = z.infer<typeof leagueEntrySchema>;
export type TftSummonerDto = z.infer<typeof summonerSchema>;
export type AccountDto = z.infer<typeof accountSchema>;
export type TftActiveGameDto = z.infer<typeof activeGameSchema>;
