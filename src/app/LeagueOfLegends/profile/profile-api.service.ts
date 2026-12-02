import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BuildDataService } from '../../core/data/build-data.service';
import { LiveGame, LolMatch, LolProfile, LolQueueFilter, Mastery, NormsFile, ProfileErrorCode, SeasonRow } from './profile-types';

export class ProfileError extends Error {
  constructor(
    readonly code: ProfileErrorCode,
    readonly retryAfter: number | null = null
  ) {
    super(code);
  }
}

const BATCH = 5;

function toError(e: unknown): ProfileError {
  if (e instanceof HttpErrorResponse) {
    const body = (e.error ?? {}) as { error?: ProfileErrorCode; retryAfter?: number | null };
    const header = Number(e.headers?.get('Retry-After'));
    const code: ProfileErrorCode =
      e.status === 410 ? 'excluded' : (body.error ?? (e.status === 404 ? 'not-found' : e.status === 429 ? 'busy' : 'unavailable'));
    return new ProfileError(code, body.retryAfter ?? (header || null));
  }
  return new ProfileError('unavailable');
}

/** Calls of the profile endpoints of the Worker (`/api/lol/*`), errors as ProfileError. */
@Injectable({ providedIn: 'root' })
export class LolProfileApi {
  private readonly http = inject(HttpClient);
  private readonly builds = inject(BuildDataService);
  private readonly matchCache = new Map<string, LolMatch>();

  private async get<T>(endpoint: string, params: Record<string, string | number>): Promise<T> {
    try {
      return await firstValueFrom(this.http.get<T>(`/api/lol/${endpoint}`, { params: new HttpParams({ fromObject: params }) }));
    } catch (e) {
      throw toError(e);
    }
  }

  profile(region: string, slug: string, refresh = false): Promise<LolProfile> {
    return this.get<LolProfile>('profile', { region, id: slug, ...(refresh ? { refresh: 1 } : {}) });
  }

  async matchIds(region: string, puuid: string, queue: LolQueueFilter, start: number): Promise<string[]> {
    return (await this.get<{ ids: string[] }>('match-ids', { region, puuid, queue, start })).ids;
  }

  /** Matches in batches of 5 (one Worker call each); ids the Worker could not load yet are returned as `missing`. */
  async matches(region: string, puuid: string, ids: string[]): Promise<{ matches: LolMatch[]; missing: string[]; retryAfter: number | null }> {
    const todo = ids.filter((id) => !this.matchCache.has(id));
    const batches: string[][] = [];
    for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
    const results = await Promise.all(
      batches.map((b) =>
        this.get<{ matches: LolMatch[]; missing: string[]; retryAfter: number | null }>('matches', { region, puuid, ids: b.join(',') }).catch(
          (e: ProfileError) => ({ matches: [], missing: b, retryAfter: e.retryAfter ?? 5 })
        )
      )
    );
    for (const r of results) for (const m of r.matches) this.matchCache.set(m.id, m);
    const missing = results.flatMap((r) => r.missing);
    const retry = results.map((r) => r.retryAfter).filter((x): x is number => !!x);
    return {
      matches: ids.map((id) => this.matchCache.get(id)).filter((m): m is LolMatch => !!m),
      missing,
      retryAfter: retry.length ? Math.max(...retry) : null,
    };
  }

  season(region: string, puuid: string): Promise<{ season: number | null; rows: SeasonRow[] }> {
    return this.get('season', { region, puuid });
  }

  async masteries(region: string, puuid: string): Promise<Mastery[]> {
    return (await this.get<{ masteries: Mastery[] }>('masteries', { region, puuid })).masteries;
  }

  live(region: string, puuid: string): Promise<LiveGame> {
    return this.get('live', { region, puuid });
  }

  async ladder(region: string, queue: 'solo' | 'flex', tier: string, puuid: string): Promise<number | null> {
    return (await this.get<{ position: number | null }>('ladder', { region, queue, tier, puuid })).position;
  }

  timeline(region: string, id: string): Promise<unknown> {
    return this.get('timeline', { region, id });
  }

  /** Reference values of the radar: the newest published patch that has a file (null before the first one). */
  async norms(): Promise<NormsFile | null> {
    const meta = await this.builds.meta();
    for (const p of meta?.patches ?? []) {
      const file = await firstValueFrom(this.http.get<NormsFile>(`data/lol/norms/${p.patch}.json`)).catch(() => null);
      if (file) return file;
    }
    return null;
  }
}
