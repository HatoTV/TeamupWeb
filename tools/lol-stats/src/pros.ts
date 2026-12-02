import type { ProRefs } from './aggregate/role-refs.ts';

/**
 * Pro references of the Progression tab. The ONLY allowed source is Riot Games Open Access, provided by GRID (official
 * esports data access): never Oracle's Elixir, Leaguepedia, gol.gg or any other third-party site without a written
 * licence. Key: GRID_API_KEY (GitHub secret and Cloudflare variables only), switch: PRO_STATS_ENABLED.
 *
 * Status (2026-12-02): no GRID account/key yet, and the API reference (docs.grid.gg) could not be read (JavaScript
 * portal, login). The adapter is therefore not written: once the account exists and its terms allow an ad-funded
 * site, implement `GridProStatsSource` from the official documentation, with exactly the site's stat definitions
 * (role-stats.config.ts; a stat that cannot be computed the same way stays absent and shows « — »).
 */
export interface ProStatsSource {
  readonly name: string;
  /**
   * Role means over the last major competition that is over (`competitions`, newest first, e.g. LEC, LCK, LPL, LTA,
   * Worlds), with the competition and period used; null when nothing usable was found.
   */
  roleMeans(competitions: readonly string[]): Promise<ProRefs | null>;
}

export const PRO_COMPETITIONS_DEFAULT = ['Worlds', 'LCK', 'LPL', 'LEC', 'LTA'];

/** The configured source, or null (flag off, no key, or adapter not implemented yet: pros hidden on the site). */
export function proStatsSource(env: NodeJS.ProcessEnv = process.env): ProStatsSource | null {
  if (String(env.PRO_STATS_ENABLED ?? '').toLowerCase() !== 'true') return null;
  if (!env.GRID_API_KEY) {
    console.warn('Pros: PRO_STATS_ENABLED is true but GRID_API_KEY is missing: pros stay hidden.');
    return null;
  }
  console.warn('Pros: the GRID Open Access adapter is not implemented yet (see src/pros.ts): pros stay hidden.');
  return null;
}

export const proCompetitions = (env: NodeJS.ProcessEnv = process.env): string[] =>
  (env.LOL_STATS_PRO_COMPETITIONS ? env.LOL_STATS_PRO_COMPETITIONS.split(',') : PRO_COMPETITIONS_DEFAULT).map((c) => c.trim()).filter(Boolean);
