import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BuildDataService } from '../../core/data/build-data.service';
import { PUBLIC_FLAGS } from '../../core/public-flags';
import { RouteContextService } from '../../core/route-context.service';
import { ProfileHistoryService } from '../../core/riot/profile-history.service';
import { RIOT_PLATFORMS, parseRiotIdSlug, platformBySlug, riotIdSlug } from '../../core/riot/riot-id';
import { SeoService } from '../../core/seo.service';
import { ProfileError } from '../../LeagueOfLegends/profile/profile-api.service';
import type { ProfileErrorCode } from '../../LeagueOfLegends/profile/profile-types';
import { ProfileUi } from '../../LeagueOfLegends/profile/profile-ui';
import { TftAugment, TftComp, TraitStyle } from '../logic/tft-types';
import { TftCatalog, TftDataService, defaultTftPatch } from '../tft-data.service';
import { TftChampComponent, TftItemComponent, TftTraitComponent } from '../ui/tft-ui.components';
import { TftProfile, TftProfileApi } from './tft-profile-api.service';
import {
  TFT_QUEUE_IDS,
  TftGame,
  TftGamePlayer,
  TftQueueFilter,
  isDoubleUp,
  itemUsage,
  mainTraitOf,
  ownerOf,
  placeTone,
  playStyle,
  playedComps,
  shownPlace,
  summarizeTft,
  tftTags,
  traitUsage,
  unitUsage,
} from './tft-profile-metrics';

export type TftProfileTab = 'apercu' | 'historique' | 'stats' | 'compos';
const TABS: readonly TftProfileTab[] = ['apercu', 'historique', 'stats', 'compos'];
const QUEUES: readonly TftQueueFilter[] = ['all', 'ranked', 'double_up', 'hyper_roll'];
const PAGE = 20;
const API_STYLE: Record<number, TraitStyle> = { 1: 'bronze', 2: 'silver', 3: 'gold', 4: 'prismatic' };

/** `/:lang/tft/profil/:region/:id` — TFT player profile; « coming soon » while TFT_RIOT_API_ENABLED is off. */
@Component({
  selector: 'app-tft-profile',
  standalone: true,
  imports: [TranslateModule, RouterLink, TftChampComponent, TftItemComponent, TftTraitComponent],
  templateUrl: './tft-profile.component.html',
  styleUrls: ['../../LeagueOfLegends/profile/lol-profile.component.scss', './tft-profile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-game': 'tft' },
})
export class TftProfileComponent {
  protected readonly ctx = inject(RouteContextService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(TftProfileApi);
  private readonly tft = inject(TftDataService);
  private readonly builds = inject(BuildDataService);
  private readonly translate = inject(TranslateService);
  private readonly seo = inject(SeoService);
  protected readonly history = inject(ProfileHistoryService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  protected readonly ui = new ProfileUi(this.builds, () => null, () => this.version(), () => this.ctx.lang());

  /** TFT_RIOT_API_ENABLED: until then the page only says « coming soon ». */
  protected readonly enabled = PUBLIC_FLAGS.tftProfiles;
  protected readonly tabs = TABS;
  protected readonly queues = QUEUES;

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly region = computed(() => platformBySlug(this.params().get('region')));
  protected readonly riotId = computed(() => parseRiotIdSlug(this.params().get('id') ?? ''));
  protected readonly tab = computed<TftProfileTab>(() => {
    const t = this.query().get('onglet') as TftProfileTab;
    return TABS.includes(t) ? t : 'apercu';
  });

  protected readonly profile = signal<TftProfile | null>(null);
  protected readonly error = signal<{ code: ProfileErrorCode; retryAfter: number | null } | null>(null);
  protected readonly loading = signal(true);
  protected readonly catalog = signal<TftCatalog | null>(null);
  protected readonly augments = signal<Map<string, TftAugment>>(new Map());
  protected readonly comps = signal<TftComp[]>([]);
  protected readonly version = signal<string | null>(null);
  protected readonly queue = signal<TftQueueFilter>('all');
  protected readonly ids = signal<string[]>([]);
  protected readonly games = signal<TftGame[]>([]);
  protected readonly gamesLoading = signal(false);
  protected readonly hasMore = signal(true);
  protected readonly pending = signal<number | null>(null);
  protected readonly expanded = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly now = signal(Date.now());

  protected readonly puuid = computed(() => this.profile()?.account.puuid ?? '');
  /** Games of the current set and of the queue filter, newest first. */
  protected readonly setGames = computed(() => {
    const set = this.catalog()?.data.set;
    const q = this.queue();
    return this.games().filter((g) => (!set || g.set === set) && (q === 'all' || TFT_QUEUE_IDS[q].includes(g.queue)));
  });
  protected readonly recent = computed(() => this.setGames().slice(0, PAGE));
  protected readonly summary = computed(() => summarizeTft(this.recent(), this.puuid()));
  protected readonly style = computed(() => {
    const c = this.catalog();
    return c ? playStyle(this.recent(), this.puuid(), c, this.comps()) : null;
  });
  protected readonly tags = computed(() => {
    const c = this.catalog();
    return c ? tftTags(this.recent(), this.puuid(), c, this.comps()) : [];
  });
  protected readonly favoriteTraits = computed(() => traitUsage(this.setGames(), this.puuid()).slice(0, 5));
  protected readonly favoriteUnits = computed(() => {
    const c = this.catalog();
    return c ? unitUsage(this.setGames(), this.puuid(), c) : [];
  });
  protected readonly items = computed(() => itemUsage(this.setGames(), this.puuid()));
  protected readonly traitsAll = computed(() => traitUsage(this.setGames(), this.puuid()));
  protected readonly played = computed(() => {
    const c = this.catalog();
    return c ? playedComps(this.setGames(), this.puuid(), c, this.comps()) : [];
  });
  protected readonly histogramMax = computed(() => Math.max(1, ...this.summary().histogram));
  protected readonly liveMinutes = computed(() => {
    const start = this.profile()?.live?.start;
    return start ? Math.max(0, Math.floor((this.now() - start) / 60000)) : null;
  });
  protected readonly refreshIn = computed(() => Math.max(0, Math.ceil(((this.profile()?.refreshAvailableAt ?? 0) - this.now()) / 1000)));
  protected readonly favorite = computed(() => {
    const p = this.profile();
    return !!p && this.history.favorites().some((f) => f.game === 'tft' && f.region === p.region && f.gameName === p.account.gameName && f.tagLine === p.account.tagLine);
  });

  private token = 0;

  constructor() {
    if (this.browser) {
      const timer = setInterval(() => this.now.set(Date.now()), 1000);
      inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }
    effect(() => {
      const region = this.region();
      const id = this.riotId();
      untracked(() => void this.load(region?.slug ?? null, id ? riotIdSlug(id) : null));
    });
    effect(() => {
      const lang = this.ctx.lang();
      untracked(async () => {
        this.catalog.set(await this.tft.catalog(lang));
        this.augments.set(await this.tft.augments(lang));
        const meta = await this.builds.meta();
        this.version.set(meta?.patches?.[0]?.ddragonVersion ?? null);
        // Published comps (statistics public): games are named after them.
        if (PUBLIC_FLAGS.tftStats) {
          const m = await this.tft.meta();
          const patch = defaultTftPatch(m);
          const file = patch ? await this.tft.stats(patch, 'ranked', 'platinum_plus') : null;
          this.comps.set(file?.comps ?? []);
        }
      });
    });
    // SEO: noindex, « Pseudo#TAG — Profil TFT ».
    effect(() => {
      this.ctx.lang();
      const p = this.profile();
      const id = this.riotId();
      const name = p ? `${p.account.gameName}#${p.account.tagLine}` : id ? `${id.gameName}#${id.tagLine}` : '';
      untracked(() =>
        this.translate.get(['TFTPROFILE.SEO_TITLE', 'TFTPROFILE.SEO_DESCRIPTION'], { name }).subscribe((t: Record<string, string>) =>
          this.seo.setPage({ title: t['TFTPROFILE.SEO_TITLE'], description: t['TFTPROFILE.SEO_DESCRIPTION'], noindex: true })
        )
      );
    });
  }

  private async load(region: string | null, slug: string | null): Promise<void> {
    const token = ++this.token;
    this.profile.set(null);
    this.games.set([]);
    this.ids.set([]);
    this.error.set(null);
    this.expanded.set(null);
    this.loading.set(true);
    if (!this.enabled) {
      this.loading.set(false);
      return; // no call to the TFT API while it is not enabled
    }
    if (!region || !slug) {
      this.error.set({ code: 'bad-request', retryAfter: null });
      this.loading.set(false);
      return;
    }
    if (!this.browser) return;
    try {
      const profile = await this.api.profile(region, slug);
      if (token !== this.token) return;
      this.profile.set(profile);
      this.history.addRecent({ gameName: profile.account.gameName, tagLine: profile.account.tagLine, region: profile.region, game: 'tft' });
      const canonical = riotIdSlug(profile.account);
      if (canonical !== slug) void this.router.navigate([this.ctx.link(`/tft/profil/${profile.region}/${canonical}`)], { queryParamsHandling: 'preserve', replaceUrl: true });
      await this.loadGames(true);
    } catch (e) {
      if (token !== this.token) return;
      const err = e instanceof ProfileError ? e : new ProfileError('unavailable');
      this.error.set({ code: err.code, retryAfter: err.retryAfter });
    } finally {
      if (token === this.token) this.loading.set(false);
    }
  }

  protected async loadGames(reset = false): Promise<void> {
    const p = this.profile();
    if (!p) return;
    const token = this.token;
    this.gamesLoading.set(true);
    try {
      const ids = await this.api.matchIds(p.region, p.account.puuid, reset ? 0 : this.ids().length);
      if (token !== this.token) return;
      const all = reset ? ids : [...this.ids(), ...ids];
      this.ids.set(all);
      this.hasMore.set(ids.length === PAGE);
      const res = await this.api.matches(p.region, p.account.puuid, all);
      if (token !== this.token) return;
      this.games.set(res.games);
      this.pending.set(res.retryAfter);
      if (res.retryAfter) setTimeout(() => token === this.token && this.loadGames(false).catch(() => {}), res.retryAfter * 1000);
    } catch (e) {
      if (e instanceof ProfileError && e.code === 'busy') this.pending.set(e.retryAfter ?? 5);
    } finally {
      if (token === this.token) this.gamesLoading.set(false);
    }
  }

  protected async refresh(): Promise<void> {
    const p = this.profile();
    if (!p || this.refreshIn() > 0) return;
    try {
      const fresh = await this.api.profile(p.region, riotIdSlug(p.account), true);
      this.profile.set(fresh);
      await this.loadGames(true);
    } catch (e) {
      if (e instanceof ProfileError && e.code === 'too-soon' && e.retryAfter) this.profile.set({ ...p, refreshAvailableAt: Date.now() + e.retryAfter * 1000 });
    }
  }

  protected toggleFavorite(): void {
    const p = this.profile();
    if (p) this.history.toggleFavorite({ gameName: p.account.gameName, tagLine: p.account.tagLine, region: p.region, game: 'tft' });
  }

  protected async copyLink(): Promise<void> {
    if (!this.browser) return;
    try {
      await navigator.clipboard.writeText(location.href.split('?')[0]!);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // clipboard refused
    }
  }

  protected setQueue(q: TftQueueFilter): void {
    this.queue.set(q);
    this.expanded.set(null);
  }

  protected toggle(id: string): void {
    this.expanded.set(this.expanded() === id ? null : id);
  }

  // ---------- view helpers ----------

  protected me(g: TftGame): TftGamePlayer {
    return ownerOf(g, this.puuid())!;
  }
  protected place(g: TftGame, p: TftGamePlayer): number {
    return shownPlace(g, p);
  }
  protected tone(g: TftGame, p: TftGamePlayer): string {
    return placeTone(g, p);
  }
  protected isDoubleUp = isDoubleUp;
  protected ordinal(n: number): string {
    return this.translate.instant(n === 1 ? 'TFTPROFILE.FIRST' : 'TFTPROFILE.NTH', { n });
  }
  protected queueKey(queue: number): string {
    return queue === 1100 ? 'TFTPROFILE.QUEUES.ranked' : queue === 1160 ? 'TFTPROFILE.QUEUES.double_up' : queue === 1130 ? 'TFTPROFILE.QUEUES.hyper_roll' : 'TFTPROFILE.QUEUES.other';
  }
  /** `30` → « 5-6 » (stage-round). */
  protected round(lastRound: number): string {
    if (lastRound <= 4) return `1-${lastRound}`;
    const r = lastRound - 4;
    return `${2 + Math.floor((r - 1) / 7)}-${((r - 1) % 7) + 1}`;
  }
  protected activeTraits(p: TftGamePlayer): Array<{ id: string; count: number; style: TraitStyle }> {
    const c = this.catalog();
    return p.traits
      .filter(([, , s]) => s > 0)
      .map(([id, count, s]) => ({ id, count, style: (c?.trait(id)?.breakpoints.length === 1 ? 'unique' : API_STYLE[s] ?? 'bronze') as TraitStyle, rank: s }))
      .sort((a, b) => b.rank - a.rank || b.count - a.count)
      .map(({ id, count, style }) => ({ id, count, style }));
  }
  protected mainTraits(p: TftGamePlayer) {
    return this.activeTraits(p).slice(0, 3);
  }
  protected mainTraitName(p: TftGamePlayer): string {
    const c = this.catalog();
    const t = c ? mainTraitOf(p, c) : null;
    return t ? (c?.trait(t)?.name ?? t) : '';
  }
  protected traitIcon(id: string) {
    return this.catalog()?.trait(id);
  }
  protected champion(id: string) {
    return this.catalog()?.champion(id);
  }
  protected itemsOf(ids: string[]) {
    return ids.map((i) => this.catalog()?.item(i));
  }
  protected augment(id: string): TftAugment {
    return this.augments().get(id) ?? { id, name: id.replace(/^(DA_\d*_?|TFT\d*_Augment_)/, '').replace(/([a-z])([A-Z])/g, '$1 $2'), icon: null };
  }
  protected traitName(id: string): string {
    return this.catalog()?.trait(id)?.name ?? id;
  }
  protected compName(c: { comp: TftComp | null; trait: string | null; carry: string | null }): string {
    const trait = c.trait ? this.traitName(c.trait) : '';
    const carry = c.carry ? (this.champion(c.carry)?.name ?? '') : '';
    return [trait, carry].filter(Boolean).join(' · ') || this.translate.instant('TFTPROFILE.OTHER_COMP');
  }
  protected profileLink(p: TftGamePlayer): string | null {
    const region = this.profile()?.region;
    return p.name && p.tag && region ? this.ctx.link(`/tft/profil/${region}/${encodeURIComponent(riotIdSlug({ gameName: p.name, tagLine: p.tag }))}`) : null;
  }
  protected lolLink(): string | null {
    const id = this.riotId();
    const region = this.region()?.slug ?? 'euw';
    return id ? this.ctx.link(`/lol/profil/${region}/${encodeURIComponent(riotIdSlug(id))}`) : null;
  }
  protected otherRegions(): string[] {
    return RIOT_PLATFORMS.map((p) => p.slug).filter((s) => s !== this.region()?.slug);
  }
  protected slug(): string {
    const id = this.riotId();
    return id ? riotIdSlug(id) : '';
  }
  protected lobby(g: TftGame): TftGamePlayer[] {
    return [...g.players].sort((a, b) => a.placement - b.placement);
  }
  protected pct(v: number): string {
    return this.ui.pct(v, 1);
  }
  protected place2(v: number): string {
    return this.ui.num(v, 2);
  }
}
