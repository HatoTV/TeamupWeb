import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ProfileError } from '../../LeagueOfLegends/profile/profile-api.service';
import type { ProfileErrorCode, RankedEntry } from '../../LeagueOfLegends/profile/profile-types';
import type { TftGame } from './tft-profile-metrics';

export interface TftRanked extends RankedEntry {
  /** Hyper Roll: rated tier (GRAY … ORANGE) and rating instead of tier / LP. */
  ratedTier: string | null;
  rating: number | null;
}

export interface TftProfile {
  region: string;
  platform: string;
  account: { puuid: string; gameName: string; tagLine: string };
  summoner: { level: number; icon: number };
  ranked: { ranked: TftRanked | null; double_up: TftRanked | null; hyper_roll: TftRanked | null };
  /** Ladder position (#) for Master and above. */
  position: number | null;
  live: { start: number | null; queue: number | null } | null;
  updatedAt: number;
  refreshAvailableAt: number;
  testData: boolean;
}

const BATCH = 5;

function toError(e: unknown): ProfileError {
  if (e instanceof HttpErrorResponse) {
    const body = (e.error ?? {}) as { error?: ProfileErrorCode; retryAfter?: number | null };
    const code: ProfileErrorCode = e.status === 410 ? 'excluded' : (body.error ?? (e.status === 404 ? 'not-found' : e.status === 429 ? 'busy' : 'unavailable'));
    return new ProfileError(code, body.retryAfter ?? null);
  }
  return new ProfileError('unavailable');
}

/** Calls of the TFT profile endpoints of the Worker (`/api/tft/*`). */
@Injectable({ providedIn: 'root' })
export class TftProfileApi {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, TftGame>();

  private async get<T>(endpoint: string, params: Record<string, string | number>): Promise<T> {
    try {
      return await firstValueFrom(this.http.get<T>(`/api/tft/${endpoint}`, { params: new HttpParams({ fromObject: params }) }));
    } catch (e) {
      throw toError(e);
    }
  }

  profile(region: string, slug: string, refresh = false): Promise<TftProfile> {
    return this.get('profile', { region, id: slug, ...(refresh ? { refresh: 1 } : {}) });
  }

  async matchIds(region: string, puuid: string, start: number): Promise<string[]> {
    return (await this.get<{ ids: string[] }>('match-ids', { region, puuid, start })).ids;
  }

  async matches(region: string, puuid: string, ids: string[]): Promise<{ games: TftGame[]; retryAfter: number | null }> {
    const todo = ids.filter((id) => !this.cache.has(id));
    const batches: string[][] = [];
    for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
    const results = await Promise.all(
      batches.map((b) =>
        this.get<{ matches: TftGame[]; missing: string[]; retryAfter: number | null }>('matches', { region, puuid, ids: b.join(',') }).catch((e: ProfileError) => ({
          matches: [] as TftGame[],
          missing: b,
          retryAfter: e.retryAfter ?? 5,
        }))
      )
    );
    for (const r of results) for (const m of r.matches) this.cache.set(m.id, m);
    const retry = results.filter((r) => r.missing.length).map((r) => r.retryAfter ?? 5);
    return { games: ids.map((id) => this.cache.get(id)).filter((g): g is TftGame => !!g), retryAfter: retry.length ? Math.max(...retry) : null };
  }
}
