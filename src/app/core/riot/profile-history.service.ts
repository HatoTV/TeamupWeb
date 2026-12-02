import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { DEFAULT_PLATFORM, RiotId, platformBySlug, riotIdKey } from './riot-id';

export interface SavedProfile extends RiotId {
  region: string;
  game: 'lol' | 'tft';
}

const RECENT_KEY = 'teamupp.profiles.recent';
const FAVORITES_KEY = 'teamupp.profiles.favorites';
const REGION_KEY = 'teamupp.profiles.region';
const MAX_RECENT = 6;

const same = (a: SavedProfile, b: SavedProfile) => a.game === b.game && a.region === b.region && riotIdKey(a) === riotIdKey(b);

/** Recent profile searches, favourites and the last region chosen: browser storage only (localStorage). */
@Injectable({ providedIn: 'root' })
export class ProfileHistoryService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly recent = signal<SavedProfile[]>(this.read(RECENT_KEY));
  readonly favorites = signal<SavedProfile[]>(this.read(FAVORITES_KEY));
  readonly region = signal<string>(this.readRegion());

  private read(key: string): SavedProfile[] {
    if (!this.browser) return [];
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(list)
        ? list.filter((p) => p && typeof p.gameName === 'string' && typeof p.tagLine === 'string' && platformBySlug(p.region) && (p.game === 'lol' || p.game === 'tft'))
        : [];
    } catch {
      return [];
    }
  }

  private readRegion(): string {
    if (!this.browser) return DEFAULT_PLATFORM;
    const saved = localStorage.getItem(REGION_KEY);
    return platformBySlug(saved)?.slug ?? DEFAULT_PLATFORM;
  }

  private write(key: string, list: SavedProfile[]): void {
    if (!this.browser) return;
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      // storage full or disabled: the lists stay in memory
    }
  }

  setRegion(slug: string): void {
    if (!platformBySlug(slug)) return;
    this.region.set(slug);
    if (this.browser) localStorage.setItem(REGION_KEY, slug);
  }

  addRecent(profile: SavedProfile): void {
    const list = [profile, ...this.recent().filter((p) => !same(p, profile))].slice(0, MAX_RECENT);
    this.recent.set(list);
    this.write(RECENT_KEY, list);
  }

  isFavorite(profile: SavedProfile): boolean {
    return this.favorites().some((p) => same(p, profile));
  }

  toggleFavorite(profile: SavedProfile): void {
    const list = this.isFavorite(profile) ? this.favorites().filter((p) => !same(p, profile)) : [profile, ...this.favorites()];
    this.favorites.set(list);
    this.write(FAVORITES_KEY, list);
  }
}
