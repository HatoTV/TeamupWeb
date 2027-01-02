import { TFT_GUIDE } from './tft-guide.data';

export type HealthZone = 'invest' | 'stabilise' | 'spend';

/** Stages of the health budget; the last one stands for « 6 and later » (same loss from there on). */
export const BUDGET_STAGES: readonly number[] = TFT_GUIDE.damage.filter((d) => d.typicalLoss !== null).map((d) => d.stage);
const LAST_STAGE = BUDGET_STAGES[BUDGET_STAGES.length - 1]!;
const LOSS = new Map(TFT_GUIDE.damage.map((d) => [d.stage, d.typicalLoss]));

/**
 * Losses a player can take from the start of `stage` while staying above 0 health: the typical loss of the stage for each
 * of its fights against players, then the loss of the next stage.
 */
export function lossesLeft(health: number, stage: number): number {
  let losses = 0;
  for (let s = stage; ; s++) {
    const loss = LOSS.get(Math.min(s, LAST_STAGE)) ?? 0;
    if (loss <= 0) return losses;
    for (let fight = 0; fight < TFT_GUIDE.fightsPerStage; fight++) {
      health -= loss;
      if (health <= 0) return losses;
      losses++;
    }
  }
}

export const healthZone = (losses: number): HealthZone => (losses >= 4 ? 'invest' : losses >= 2 ? 'stabilise' : 'spend');
