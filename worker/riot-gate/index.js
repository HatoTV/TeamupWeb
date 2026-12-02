// Global queue of the Riot API calls made by the site (player profiles), one Durable Object per routing host
// (`euw1`, `europe`…). Deployed as its own Worker `teamupp-riot-gate` (worker/riot-gate/wrangler.jsonc) because
// Cloudflare does not create version (preview) URLs for a Worker that implements a Durable Object; the site Worker
// binds to it with `script_name`.
//
// The production key is shared with the statistics collector (GitHub Actions), so the gate does not only count its
// own calls: each Riot response reports the application counters of the key (`X-App-Rate-Limit-Count`), which the
// gate adds to the calls granted since. A call is granted while every window stays under 96 % of its limit (the collector stops at 80 %); a 429
// blocks the host (or the method) until `Retry-After`.

import { DurableObject } from 'cloudflare:workers';
import { RiotLimiter } from './limiter.js';

export class RiotGate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.limiter = new RiotLimiter();
  }

  async acquire(cost = 1, method = '') {
    return this.limiter.acquire(cost, method);
  }

  async report(info) {
    this.limiter.report(info);
  }
}

export default {
  fetch() {
    return new Response('Not found', { status: 404 });
  },
};
