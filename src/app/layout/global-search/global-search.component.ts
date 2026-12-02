import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { RouteContextService } from '../../core/route-context.service';
import { ProfileHistoryService, SavedProfile } from '../../core/riot/profile-history.service';
import { RIOT_PLATFORMS, RiotId, parseRiotIdInput, riotIdSlug } from '../../core/riot/riot-id';
import { PUBLIC_FLAGS } from '../../core/public-flags';
import { normalizeForSearch } from '../../core/slug';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { SearchEntry, SearchGroup, SearchIndexService } from './search-index.service';

let nextId = 0;

/**
 * Global search as an ARIA 1.2 combobox (input + listbox), fully keyboard operable:
 * ↑/↓ move, Enter opens, Escape closes then clears, "/" focuses the top bar instance.
 */
@Component({
  selector: 'app-global-search',
  standalone: true,
  imports: [TranslateModule, IconComponent],
  templateUrl: './global-search.component.html',
  styleUrl: './global-search.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': '"search search--" + variant()',
    '(document:keydown)': 'onDocumentKeydown($event)',
  },
})
export class GlobalSearchComponent {
  /** `bar`: compact top bar field · `hero`: large field on the home hero · `panel`: mobile overlay. */
  readonly variant = input<'bar' | 'hero' | 'panel'>('bar');
  /** Enables the "/" keyboard shortcut (only one instance should have it). */
  readonly shortcut = input(false);
  /** Shows a submit button (home hero) that opens the highlighted or first result. */
  readonly withSubmit = input(false);
  readonly navigated = output<void>();

  private readonly index = inject(SearchIndexService);
  private readonly router = inject(Router);
  private readonly ctx = inject(RouteContextService);
  protected readonly history = inject(ProfileHistoryService);
  protected readonly platforms = RIOT_PLATFORMS;
  private readonly http = inject(HttpClient);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly inputRef = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly uid = `search-${nextId++}`;
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(-1);

  /** A Riot ID being typed (`Pseudo#TAG`): profile links and the region select. */
  protected readonly riotId = computed(() => parseRiotIdInput(this.query()));
  protected readonly typingRiotId = computed(() => this.query().includes('#'));
  /** Name typed without its tag (3 to 16 characters): verified suggestions with the region's default tag. */
  private readonly partialName = computed(() => {
    const q = this.query().trim().replace(/\s+/g, ' ');
    return !q.includes('#') && q.length >= 3 && q.length <= 16 ? q : null;
  });
  /** Region select: while a Riot ID or a player name may be typed. */
  protected readonly showRegion = computed(() => this.typingRiotId() || !!this.partialName());
  /** Accounts found for `key` (name|region) by /api/lol/suggest. */
  private readonly suggestions = signal<{ key: string; players: RiotId[] }>({ key: '', players: [] });

  /** Champions first, then player profiles, then guides and mechanics. */
  protected readonly groups = computed(() => {
    this.ctx.lang(); // re-translate guide labels when the language changes
    const profiles = this.profileGroup();
    const rest = this.index.search(this.query());
    const champions = rest.filter((g) => g.id === 'champions');
    return [...champions, ...(profiles ? [profiles] : []), ...rest.filter((g) => g.id !== 'champions')];
  });

  /**
   * Profiles: « View LoL profile » / « View TFT profile » for a typed Riot ID (TFT only when the TFT profiles are
   * enabled), then the favourites and recent searches matching the text (all of them when the field is empty).
   */
  private readonly profileGroup = computed((): SearchGroup | null => {
    const id = this.riotId();
    const region = this.history.region();
    const entries: SearchEntry[] = [];
    const found: RiotId[] = id ? [id] : [];
    const partial = this.partialName();
    const sug = this.suggestions();
    if (!id && partial && sug.key === `${partial.toLowerCase()}|${region}`) found.push(...sug.players);
    for (const [i, p] of found.entries()) {
      const label = `${p.gameName}#${p.tagLine}`;
      const slug = encodeURIComponent(riotIdSlug(p));
      const detail = region.toUpperCase();
      entries.push({ id: `profile-lol-${i}`, group: 'profiles', label, detail, labelKey: 'SEARCH.VIEW_LOL_PROFILE', path: `/lol/profil/${region}/${slug}` });
      if (PUBLIC_FLAGS.tftProfiles) {
        entries.push({ id: `profile-tft-${i}`, group: 'profiles', label, detail, labelKey: 'SEARCH.VIEW_TFT_PROFILE', path: `/tft/profil/${region}/${slug}` });
      }
    }
    const q = normalizeForSearch(this.query().split('#')[0] ?? '');
    const saved = [...this.history.favorites().map((p) => ({ p, fav: true })), ...this.history.recent().map((p) => ({ p, fav: false }))]
      .filter(({ p }) => p.game === 'lol' || PUBLIC_FLAGS.tftProfiles)
      .filter(({ p }) => !q || normalizeForSearch(p.gameName).includes(q));
    const seen = new Set<string>();
    for (const { p, fav } of saved) {
      const key = `${p.game}|${p.region}|${p.gameName.toLowerCase()}#${p.tagLine.toLowerCase()}`;
      if (seen.has(key) || entries.length >= 6) continue;
      seen.add(key);
      entries.push(this.savedEntry(p, fav));
    }
    return entries.length ? { id: 'profiles', labelKey: 'SEARCH.GROUP_PROFILES', entries } : null;
  });
  protected readonly flat = computed(() => this.groups().flatMap((g) => g.entries));
  protected readonly expanded = computed(() => this.open() && (this.query().trim().length > 0 || this.flat().length > 0));
  protected readonly activeId = computed(() => {
    const entry = this.flat()[this.active()];
    return entry && this.expanded() ? this.optionId(entry) : null;
  });

  constructor() {
    // Player suggestions for a name typed without its tag (debounced; the Worker verifies and caches each name).
    effect((onCleanup) => {
      const name = this.partialName();
      const region = this.history.region();
      if (!this.browser || !name) return;
      const key = `${name.toLowerCase()}|${region}`;
      if (this.suggestions().key === key) return;
      const timer = setTimeout(() => {
        this.http
          .get<{ players: RiotId[] }>('/api/lol/suggest', { params: new HttpParams({ fromObject: { region, q: name } }) })
          .subscribe({
            next: (r) => this.suggestions.set({ key, players: r.players ?? [] }),
            error: () => this.suggestions.set({ key, players: [] }),
          });
      }, 300);
      onCleanup(() => clearTimeout(timer));
    });
  }

  private savedEntry(p: SavedProfile, favorite: boolean): SearchEntry {
    return {
      id: `saved-${favorite ? 'f' : 'r'}-${p.game}-${p.region}-${p.gameName}-${p.tagLine}`,
      group: 'profiles',
      label: `${p.gameName}#${p.tagLine}`,
      detail: `${p.game === 'lol' ? 'LoL' : 'TFT'} · ${p.region.toUpperCase()}`,
      labelKey: favorite ? 'SEARCH.FAVORITES' : 'SEARCH.RECENT',
      path: `/${p.game}/profil/${p.region}/${encodeURIComponent(riotIdSlug(p))}`,
    };
  }

  protected setRegion(slug: string): void {
    this.history.setRegion(slug);
  }

  focus(): void {
    this.inputRef().nativeElement.focus();
  }

  protected optionId(entry: SearchEntry): string {
    return `${this.uid}-${entry.id}`;
  }

  protected indexOf(entry: SearchEntry): number {
    return this.flat().indexOf(entry);
  }

  protected onFocus(): void {
    void this.index.load();
    this.open.set(true);
  }

  protected onInput(value: string): void {
    this.query.set(value);
    this.open.set(true);
    this.active.set(-1);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.flat().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.open.set(true);
        if (count) this.active.set((this.active() + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.open.set(true);
        if (count) this.active.set((this.active() - 1 + count) % count);
        break;
      case 'Enter': {
        const entry = this.flat()[Math.max(this.active(), 0)];
        if (entry && this.expanded()) {
          event.preventDefault();
          this.select(entry);
        }
        break;
      }
      case 'Escape':
        if (this.expanded()) {
          event.preventDefault();
          this.close();
        } else if (this.query()) {
          event.preventDefault();
          this.query.set('');
        }
        break;
      case 'Tab':
        this.close();
        break;
    }
  }

  protected onDocumentKeydown(event: KeyboardEvent): void {
    if (!this.shortcut() || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    event.preventDefault();
    this.focus();
  }

  protected submit(): void {
    const entry = this.flat()[Math.max(this.active(), 0)];
    if (entry && this.query().trim()) this.select(entry);
    else this.focus();
  }

  protected close(): void {
    this.open.set(false);
    this.active.set(-1);
  }

  protected select(entry: SearchEntry): void {
    void this.router.navigate([this.ctx.link(entry.path)], {
      fragment: entry.fragment,
      queryParams: entry.queryParams,
    });
    this.query.set('');
    this.close();
    this.inputRef().nativeElement.blur();
    this.navigated.emit();
  }
}
