// TFT flags, read on the server side only (GitHub Actions variables, Worker variables). See docs/ACTIVATION_TFT.md.
//   TFT_RIOT_API_ENABLED  false  allows the TFT API calls (collection, TFT profile, TFT live game)
//   TFT_STATS_PUBLIC      false  shows the public TFT statistics (comps, tiers, places, items × champions)
//   TFT_DATA_SOURCE       riot   `fixtures` locally and on previews (synthetic or recorded games); forbidden in production
//   DEPLOY_ENV            local  `production` in deploy-production.yml, `preview` in preview.yml
//   PRO_STATS_ENABLED     false  pro references of the Progression tab (GRID Open Access, tools/lol-stats/src/pros.ts)
// The browser only receives the booleans it needs (src/app/core/public-flags.ts, written by tools/public-flags.mjs).

const bool = (v) => String(v ?? '').trim().toLowerCase() === 'true';

export function readFlags(env = process.env) {
  const source = String(env.TFT_DATA_SOURCE || 'riot').trim().toLowerCase();
  if (source !== 'riot' && source !== 'fixtures') throw new Error(`TFT_DATA_SOURCE must be riot or fixtures (got "${source}")`);
  const deployEnv = String(env.DEPLOY_ENV || 'local').trim().toLowerCase();
  if (deployEnv === 'production' && source === 'fixtures') {
    throw new Error('TFT_DATA_SOURCE=fixtures is forbidden in production (test data must never reach www.teamupp.eu)');
  }
  return {
    tftRiotApi: bool(env.TFT_RIOT_API_ENABLED),
    tftStatsPublic: bool(env.TFT_STATS_PUBLIC),
    proStats: bool(env.PRO_STATS_ENABLED),
    source,
    deployEnv,
  };
}

/** Compositions page and TFT profile are indexed only when both flags are on. */
export const tftIndexable = (flags) => flags.tftRiotApi && flags.tftStatsPublic;
