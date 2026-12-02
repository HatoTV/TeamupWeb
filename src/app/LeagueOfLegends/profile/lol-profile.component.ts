import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BuildDataService, StaticCore } from '../../core/data/build-data.service';
import { RouteContextService } from '../../core/route-context.service';
import { ProfileHistoryService } from '../../core/riot/profile-history.service';
import { RIOT_PLATFORMS, parseRiotIdInput, parseRiotIdSlug, platformBySlug, riotIdSlug } from '../../core/riot/riot-id';
import { SeoService } from '../../core/seo.service';
import { MatchRowComponent } from './match-row.component';
import { ProfileError, LolProfileApi, ProgressionAnswer } from './profile-api.service';
import {
  LOWER_IS_BETTER,
  Radar,
  RadarAxis,
  currentStreak,
  gameMetrics,
  mainRole,
  meanMetric,
  movingAverage,
  playedWith,
  playerTags,
  radar,
  recentForm,
  rowOf,
  seasonDeltas,
  strengthAndWeakness,
  summarize,
  tierReference,
} from './profile-metrics';
import { APEX_TIERS, LiveGame, LolMatch, LolProfile, LolQueueFilter, Mastery, NormMetric, NormsFile, ProfileErrorCode, SeasonRow, Tier } from './profile-types';
import { ProfileUi, QUEUE_KEYS, queueKey } from './profile-ui';
import { RadarAxisView, RadarChartComponent, StatTrendComponent, TrendPoint, WinRingComponent } from './profile-charts.component';
import { LolProgressionComponent } from './progression/lol-progression.component';
import { ROLE_SLUGS, RoleRefs, referenceValue, statPercentile } from './progression/progression-refs';
import { PROGRESSION_SETTINGS, ROLE_STATS, STATS, StatKey } from './progression/role-stats.config';

export type ProfileTab = 'apercu' | 'progression' | 'champions' | 'maitrises' | 'en-direct';
const TABS: readonly ProfileTab[] = ['apercu', 'progression', 'champions', 'maitrises', 'en-direct'];
const QUEUES: readonly LolQueueFilter[] = ['all', 'solo', 'flex', 'aram'];
const PAGE = 20;
const INDICATORS = ['csPerMin', 'dmgPerMin', 'visionPerMin', 'goldPerMin'] as const;
type ChampionSort = 'games' | 'winRate' | 'kda' | 'csPerMin';

/** `/:lang/lol/profil/:region/:id` — LoL player profile (data: worker/riot/lol.js). */
@Component({
  selector: 'app-lol-profile',
  standalone: true,
  imports: [TranslateModule, RouterLink, DecimalPipe, MatchRowComponent, RadarChartComponent, StatTrendComponent, WinRingComponent, LolProgressionComponent],
  templateUrl: './lol-profile.component.html',
  styleUrl: './lol-profile.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-game': 'lol' },
})
export class LolProfileComponent {
  protected readonly ctx = inject(RouteContextService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(LolProfileApi);
  private readonly builds = inject(BuildDataService);
  private readonly translate = inject(TranslateService);
  private readonly seo = inject(SeoService);
  protected readonly history = inject(ProfileHistoryService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  protected readonly ui = new ProfileUi(this.builds, () => this.core(), () => this.version(), () => this.ctx.lang());

  protected readonly platforms = RIOT_PLATFORMS;
  protected readonly tabs = TABS;
  protected readonly roleSlugs = ROLE_SLUGS;
  /** « New » badge of the Progression tab (30 days, PROGRESSION_SETTINGS.newBadgeUntil). */
  protected readonly newTab: ProfileTab | null = Date.now() < Date.parse(PROGRESSION_SETTINGS.newBadgeUntil) ? 'progression' : null;
  protected readonly queues = QUEUES;
  protected readonly queueKeys = QUEUE_KEYS;
  protected readonly indicators = INDICATORS;

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly region = computed(() => platformBySlug(this.params().get('region')));
  protected readonly riotId = computed(() => parseRiotIdSlug(this.params().get('id') ?? ''));
  protected readonly tab = computed<ProfileTab>(() => {
    const t = this.query().get('onglet') as ProfileTab;
    return TABS.includes(t) ? t : 'apercu';
  });

  protected readonly profile = signal<LolProfile | null>(null);
  protected readonly error = signal<{ code: ProfileErrorCode; retryAfter: number | null } | null>(null);
  protected readonly loading = signal(true);
  protected readonly core = signal<StaticCore | null>(null);
  protected readonly version = signal<string | null>(null);
  protected readonly norms = signal<NormsFile | null>(null);

  protected readonly queue = signal<LolQueueFilter>('all');
  protected readonly championFilter = signal('');
  protected readonly matchIds = signal<string[]>([]);
  protected readonly matches = signal<LolMatch[]>([]);
  protected readonly matchesLoading = signal(false);
  protected readonly pending = signal<{ retryAfter: number } | null>(null);
  protected readonly hasMore = signal(true);
  protected readonly expanded = signal<string | null>(null);
  protected readonly season = signal<SeasonRow[]>([]);
  protected readonly positions = signal<{ solo: number | null; flex: number | null }>({ solo: null, flex: null });
  protected readonly masteries = signal<Mastery[] | null>(null);
  protected readonly live = signal<LiveGame | null>(null);
  protected readonly liveError = signal<ProfileErrorCode | null>(null);
  protected readonly championSort = signal<{ key: ChampionSort; desc: boolean }>({ key: 'games', desc: true });
  protected readonly copied = signal(false);
  protected readonly now = signal(Date.now());

  protected readonly puuid = computed(() => this.profile()?.account.puuid ?? '');
  protected readonly savedProfile = computed(() => {
    const p = this.profile();
    return p ? { gameName: p.account.gameName, tagLine: p.account.tagLine, region: p.region, game: 'lol' as const } : null;
  });
  protected readonly favorite = computed(() => {
    const s = this.savedProfile();
    return !!s && this.history.favorites().some((f) => f.game === 'lol' && f.region === s.region && f.gameName === s.gameName && f.tagLine === s.tagLine);
  });

  /** Ranked queues, the one with the most games first (shown in large; solo/duo first on a tie). */
  protected readonly rankOrder = computed<Array<'solo' | 'flex'>>(() => {
    const r = this.profile()?.ranked;
    const games = (e: { wins: number; losses: number } | null | undefined) => (e ? e.wins + e.losses : 0);
    return games(r?.flex) > games(r?.solo) ? ['flex', 'solo'] : ['solo', 'flex'];
  });
  /** Tier used for the reference values: the main queue's, else the other one's. */
  protected readonly tier = computed<Tier | null>(() => {
    const r = this.profile()?.ranked;
    const [main, other] = this.rankOrder();
    return r?.[main]?.tier ?? r?.[other]?.tier ?? null;
  });

  /** Rows of the loaded matches (newest first), filtered by champion. */
  protected readonly visibleMatches = computed(() => {
    const f = this.championFilter().trim().toLowerCase();
    const core = this.core();
    const list = this.matches();
    if (!f || !core) return list;
    return list.filter((m) => {
      const me = m.players.find((p) => p.puuid === this.puuid());
      return !!me && (core.champions[me.champ]?.name ?? '').toLowerCase().includes(f);
    });
  });
  protected readonly recentRows = computed(() =>
    this.visibleMatches()
      .slice(0, PAGE)
      .map((m) => rowOf(m, this.puuid()))
      .filter((r): r is SeasonRow => !!r)
  );
  protected readonly recent = computed(() => summarize(this.recentRows()));
  protected readonly seasonSummary = computed(() => summarize(this.seasonRowsFor(this.queue())));
  protected readonly deltas = computed(() => seasonDeltas(this.recent(), this.seasonSummary()));
  /** Recent games from the oldest to the newest (remakes grey, not counted) and the current streak. */
  protected readonly form = computed(() => recentForm(this.recentRows()));
  protected readonly streak = computed(() => currentStreak(this.recentRows()));
/** End-of-game percentiles against the tier (norms): the « vision » tag only. */
  protected readonly radar = computed(() => radar(this.recentRows(), this.norms(), this.tier(), mainRole(this.recentRows())));

  /** Progression data of the main ranked queue, last 20 games, main role (overview radar: same stats as the tab). */
  protected readonly overview = signal<ProgressionAnswer | null>(null);
  protected readonly refs = signal<RoleRefs | null>(null);
  /** Bumped by « Update »: the Progression tab asks again. */
  protected readonly reloadKey = signal(0);

  /** Overview radar: the 6 stats of the main role (role-stats.config.ts), the player and the mean of his tier. */
  protected readonly roleRadar = computed(() => {
    const d = this.overview();
    const refs = this.refs();
    const role = d?.role ?? null;
    if (!d || !role || !d.games) return null;
    const tier = this.tier();
    const list = refs?.roles[role];
    const axes = ROLE_STATS[role].map(({ stat }) => {
      const value = d.stats[stat]?.mean ?? null;
      const ref = list?.stats[stat];
      const pct = value === null ? null : statPercentile(stat, value, ref, refs?.quantiles ?? []);
      const rank = tier ? referenceValue(refs, role, stat, { kind: 'tier', tier }) : null;
      const rankPct = rank === null ? null : statPercentile(stat, rank, ref, refs?.quantiles ?? []);
      return { stat, value, pct, rank, rankPct };
    });
    const scored = axes.filter((a) => a.pct !== null);
    const sorted = [...scored].sort((a, b) => b.pct! - a.pct!);
    return {
      role,
      games: d.games,
      axes,
      hasRefs: !!list,
      rankComplete: axes.every((a) => a.rankPct !== null),
      strength: sorted[0] ?? null,
      weakness: sorted.length > 1 ? sorted[sorted.length - 1]! : null,
    };
  });
  protected readonly tags = computed(() => playerTags(this.recentRows(), this.season(), this.radar()?.scores.vision ?? null));
  protected readonly mates = computed(() => playedWith(this.matches().slice(0, PAGE), this.puuid()));
  protected readonly seasonAll = computed(() => summarize(this.season()));
  /** Season champions of the main ranked queue (solo/duo 420 or flex 440). */
  protected readonly seasonMain = computed(() => {
    const q = this.rankOrder()[0] === 'flex' ? 440 : 420;
    return summarize(this.season().filter((r) => r.q === q));
  });

  protected readonly sortedChampions = computed(() => {
    const { key, desc } = this.championSort();
    const list = [...this.seasonAll().champions];
    return list.sort((a, b) => (desc ? b[key] - a[key] : a[key] - b[key]) || b.games - a.games);
  });

  /** Roles of the season with games, the most played first; bars relative to it. */
  protected readonly playedRoles = computed(() => {
    const roles = this.seasonAll().roles.filter((r) => r.games > 0).sort((a, b) => b.games - a.games);
    return roles.map((r) => ({ ...r, width: r.games / roles[0]!.games }));
  });

  /**
   * Stat tiles: per indicator, the recent games (oldest first, remakes excluded) with their 5-game moving average,
   * their mean and the tier's reference (mean, P25–P75) for the roles played.
   */
  protected readonly tiles = computed(() => {
    const rows = this.recentRows().filter((r) => r.w !== 2).reverse();
    this.ctx.lang();
    this.core();
    return INDICATORS.map((metric) => {
      const values = rows.map((r) => gameMetrics(r)[metric]);
      const points: TrendPoint[] = rows.map((r, i) => ({
        value: values[i]!,
        tip: this.translate.instant('PROFILE.TILE_TIP', {
          date: this.ui.date(r.t),
          champion: this.ui.championName(r.c),
          value: this.withUnit(metric, values[i]!),
        }),
      }));
      const ref = tierReference(rows, this.norms(), this.tier(), metric);
      return { metric, points, average: movingAverage(values, 5), mean: meanMetric(rows, metric), ref, band: ref ? { lo: ref.p25, hi: ref.p75 } : null };
    });
  });

  protected readonly liveMinutes = computed(() => {
    const start = this.profile()?.live?.start;
    return start ? Math.max(0, Math.floor((this.now() - start) / 60000)) : null;
  });
  protected readonly refreshIn = computed(() => {
    const at = this.profile()?.refreshAvailableAt ?? 0;
    return Math.max(0, Math.ceil((at - this.now()) / 1000));
  });

  private loadToken = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    if (this.browser) {
      const timer = setInterval(() => this.now.set(Date.now()), 1000);
      destroyRef.onDestroy(() => clearInterval(timer));
    }

    // Profile (route change).
    effect(() => {
      const region = this.region();
      const id = this.riotId();
      untracked(() => void this.load(region?.slug ?? null, id ? riotIdSlug(id) : null));
    });

    // Static data in the page language.
    effect(() => {
      const lang = this.ctx.lang();
      untracked(async () => {
        const meta = await this.builds.meta();
        const version = meta?.patches?.[0]?.ddragonVersion ?? null;
        this.version.set(version);
        if (version) this.core.set(await this.builds.core(version, lang));
      });
    });

    // Tabs loaded on demand.
    effect(() => {
      const tab = this.tab();
      const puuid = this.puuid();
      if (!puuid || !this.browser) return;
      untracked(() => {
        if (tab === 'maitrises' && !this.masteries()) void this.loadMasteries();
        if (tab === 'en-direct' && !this.live()) void this.loadLive();
      });
    });

    // SEO: noindex, title « Pseudo#TAG — Profil LoL ».
    effect(() => {
      this.ctx.lang();
      const p = this.profile();
      const id = this.riotId();
      const name = p ? `${p.account.gameName}#${p.account.tagLine}` : id ? `${id.gameName}#${id.tagLine}` : '';
      untracked(() =>
        this.translate.get(['PROFILE.SEO_TITLE', 'PROFILE.SEO_DESCRIPTION'], { name }).subscribe((t: Record<string, string>) =>
          this.seo.setPage({ title: t['PROFILE.SEO_TITLE'], description: t['PROFILE.SEO_DESCRIPTION'], noindex: true })
        )
      );
    });
  }

  private async load(region: string | null, slug: string | null): Promise<void> {
    const token = ++this.loadToken;
    this.profile.set(null);
    this.matches.set([]);
    this.matchIds.set([]);
    this.season.set([]);
    this.masteries.set(null);
    this.live.set(null);
    this.expanded.set(null);
    this.error.set(null);
    this.loading.set(true);
    if (!region || !slug) {
      this.error.set({ code: 'bad-request', retryAfter: null });
      this.loading.set(false);
      return;
    }
    if (!this.browser) return; // client-side page (not prerendered)
    try {
      const [profile, norms] = await Promise.all([this.api.profile(region, slug), this.api.norms()]);
      if (token !== this.loadToken) return;
      this.profile.set(profile);
      this.norms.set(norms);
      this.history.addRecent({ gameName: profile.account.gameName, tagLine: profile.account.tagLine, region: profile.region, game: 'lol' });
      // Riot's own case in the URL (`hato-tupp` → `Hato-TUPP`).
      const canonical = riotIdSlug(profile.account);
      if (canonical !== slug) {
        void this.router.navigate([this.ctx.link(`/lol/profil/${profile.region}/${canonical}`)], { queryParamsHandling: 'preserve', replaceUrl: true });
      }
      void this.loadPositions(profile);
      await this.loadMatches(true);
      if (token === this.loadToken) {
        void this.loadSeason();
        void this.loadOverview(profile, token);
      }
    } catch (e) {
      if (token !== this.loadToken) return;
      const err = e instanceof ProfileError ? e : new ProfileError('unavailable');
      this.error.set({ code: err.code, retryAfter: err.retryAfter });
      if (err.code === 'busy' && err.retryAfter) setTimeout(() => token === this.loadToken && this.load(region, slug), err.retryAfter * 1000);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  /** Overview radar: progression of the main ranked queue (cached games only) and the references. */
  private async loadOverview(profile: LolProfile, token: number): Promise<void> {
    const queue = this.rankOrder()[0];
    const [d, refs] = await Promise.all([
      this.api.progression(profile.region, profile.account.puuid, queue, 20, null).catch(() => null),
      this.refs() ? Promise.resolve(this.refs()) : this.api.refs(),
    ]);
    if (token !== this.loadToken) return;
    this.overview.set(d);
    this.refs.set(refs);
  }

  private async loadPositions(profile: LolProfile): Promise<void> {
    const out = { solo: null as number | null, flex: null as number | null };
    for (const q of ['solo', 'flex'] as const) {
      const tier = profile.ranked[q]?.tier;
      if (tier && APEX_TIERS.includes(tier)) out[q] = await this.api.ladder(profile.region, q, tier, profile.account.puuid).catch(() => null);
    }
    this.positions.set(out);
  }

  /** First page (reset) or the next 20 matches of the queue filter. */
  protected async loadMatches(reset = false): Promise<void> {
    const p = this.profile();
    if (!p) return;
    const token = this.loadToken;
    this.matchesLoading.set(true);
    try {
      const start = reset ? 0 : this.matchIds().length;
      const ids = await this.api.matchIds(p.region, p.account.puuid, this.queue(), start);
      if (token !== this.loadToken) return;
      const all = reset ? ids : [...this.matchIds(), ...ids];
      this.matchIds.set(all);
      this.hasMore.set(ids.length === PAGE);
      await this.fetchMatches(all, token);
    } catch (e) {
      if (e instanceof ProfileError && e.code === 'busy') this.pending.set({ retryAfter: e.retryAfter ?? 5 });
    } finally {
      if (token === this.loadToken) this.matchesLoading.set(false);
    }
  }

  private async fetchMatches(ids: string[], token: number): Promise<void> {
    const p = this.profile()!;
    const res = await this.api.matches(p.region, p.account.puuid, ids);
    if (token !== this.loadToken) return;
    this.matches.set(res.matches);
    if (res.missing.length && res.retryAfter) {
      // Riot's limits reached: « update in progress », then the missing matches.
      this.pending.set({ retryAfter: res.retryAfter });
      setTimeout(() => {
        if (token !== this.loadToken) return;
        this.pending.set(null);
        void this.fetchMatches(this.matchIds(), token);
      }, res.retryAfter * 1000);
    } else {
      this.pending.set(null);
    }
  }

  private async loadSeason(): Promise<void> {
    const p = this.profile();
    if (!p) return;
    const res = await this.api.season(p.region, p.account.puuid).catch(() => null);
    // The rows of the matches just loaded are written in the background: merge them in.
    const rows = new Map((res?.rows ?? []).map((r) => [r.id, r]));
    const major = (v: string) => Number(v.split('.')[0]);
    const latest = Math.max(0, ...this.matches().map((m) => major(m.version)), ...[...rows.values()].map((r) => major(r.v)));
    for (const m of this.matches()) {
      const r = rowOf(m, p.account.puuid);
      if (r && major(r.v) === latest) rows.set(r.id, r);
    }
    this.season.set([...rows.values()].sort((a, b) => b.t - a.t));
  }

  private seasonRowsFor(queue: LolQueueFilter): SeasonRow[] {
    const q = { all: null, solo: 420, flex: 440, aram: 450 }[queue];
    return q === null ? this.season() : this.season().filter((r) => r.q === q);
  }

  private async loadMasteries(): Promise<void> {
    const p = this.profile();
    if (!p) return;
    this.masteries.set(await this.api.masteries(p.region, p.account.puuid).catch(() => []));
  }

  private async loadLive(): Promise<void> {
    const p = this.profile();
    if (!p) return;
    this.liveError.set(null);
    try {
      this.live.set(await this.api.live(p.region, p.account.puuid));
    } catch (e) {
      this.liveError.set(e instanceof ProfileError ? e.code : 'unavailable');
    }
  }

  // ---------- Actions ----------

  protected setQueue(q: LolQueueFilter): void {
    if (q === this.queue()) return;
    this.queue.set(q);
    this.expanded.set(null);
    this.matches.set([]);
    void this.loadMatches(true);
  }

  protected async refresh(): Promise<void> {
    const p = this.profile();
    if (!p || this.refreshIn() > 0) return;
    const token = ++this.loadToken;
    this.loading.set(true);
    try {
      const fresh = await this.api.profile(p.region, riotIdSlug(p.account), true);
      if (token !== this.loadToken) return;
      this.profile.set(fresh);
      this.live.set(null);
      void this.loadPositions(fresh);
      await this.loadMatches(true);
      void this.loadSeason();
      void this.loadOverview(fresh, token);
      this.reloadKey.update((k) => k + 1);
    } catch (e) {
      const err = e instanceof ProfileError ? e : new ProfileError('unavailable');
      if (err.code === 'too-soon' && err.retryAfter) this.profile.set({ ...p, refreshAvailableAt: Date.now() + err.retryAfter * 1000 });
      else if (err.code === 'busy') this.pending.set({ retryAfter: err.retryAfter ?? 5 });
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  protected toggleFavorite(): void {
    const s = this.savedProfile();
    if (s) this.history.toggleFavorite(s);
  }

  protected async copyLink(): Promise<void> {
    if (!this.browser) return;
    try {
      await navigator.clipboard.writeText(location.href.split('?')[0]!);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // clipboard refused: nothing to do
    }
  }

  protected toggle(id: string): void {
    this.expanded.set(this.expanded() === id ? null : id);
  }

  protected sortChampions(key: ChampionSort): void {
    const cur = this.championSort();
    this.championSort.set({ key, desc: cur.key === key ? !cur.desc : true });
  }

  protected profileLink(gameName: string, tagLine: string, region = this.profile()?.region ?? 'euw'): string {
    return this.ctx.link(`/lol/profil/${region}/${encodeURIComponent(riotIdSlug({ gameName, tagLine }))}`);
  }

  protected otherRegions(): string[] {
    const current = this.region()?.slug;
    return RIOT_PLATFORMS.map((p) => p.slug).filter((s) => s !== current);
  }

  protected slug(): string {
    const id = this.riotId();
    return id ? riotIdSlug(id) : '';
  }

  /** Value of a metric in its format: percentage (KP), integer (damage, gold), else 1 or 2 decimals (deaths). */
  protected metricValue(metric: NormMetric, v: number): string {
    if (metric === 'kp') return this.ui.pct(v);
    if (metric === 'dmgPerMin' || metric === 'objPerMin' || metric === 'goldPerMin') return this.ui.int(v);
    return this.ui.num(v, metric === 'deathsPerMin' ? 2 : 1);
  }

  /** « 7,8 CS/min », « 58 % » (no unit for KP). */
  protected withUnit(metric: NormMetric, v: number): string {
    const unit = this.translate.instant(`PROFILE.UNITS.${metric}`);
    return unit ? `${this.metricValue(metric, v)} ${unit}` : this.metricValue(metric, v);
  }

  /** Better than (or equal to) the reference for this metric (fewer deaths is better). */
  protected isBetter(metric: NormMetric, delta: number): boolean {
    return LOWER_IS_BETTER.has(metric) ? delta <= 0 : delta >= 0;
  }

  /** A stat in its format (role-stats.config.ts). */
  protected statValue(stat: StatKey, v: number): string {
    const f = STATS[stat].format;
    return f.percent ? this.ui.pct(v, f.digits) : this.ui.num(v, f.digits);
  }

  protected statLabel(stat: StatKey): string {
    return STATS[stat].label[this.ctx.lang() === 'fr' ? 'fr' : 'en'];
  }

  protected axisViews(r: NonNullable<ReturnType<typeof this.roleRadar>>): RadarAxisView[] {
    return r.axes.map((a) => ({
      key: a.stat,
      name: this.statLabel(a.stat),
      value: a.value === null ? '—' : this.statValue(a.stat, a.value),
      pct: a.pct ?? 0,
      pctText: a.pct === null ? '—' : this.ui.ordinal(a.pct),
      refValue: a.rank === null ? '—' : this.statValue(a.stat, a.rank),
      refPct: a.rankPct ?? 0,
      refPctText: a.rankPct === null ? '—' : this.ui.ordinal(a.rankPct),
      missing: a.pct === null,
    }));
  }

  /**
   * « Strength » / « To work on »: facts only. The stat's value and its percentile among the players of the role; for
   * the weakness, the tier mean when the player is on the wrong side of it.
   */
  protected verdict(a: NonNullable<ReturnType<typeof this.roleRadar>>['axes'][number], role: string, strength: boolean): string {
    const params = {
      axis: this.statLabel(a.stat),
      value: a.value === null ? '—' : this.statValue(a.stat, a.value),
      pct: a.pct === null ? '—' : this.ui.ordinal(a.pct),
      tier: this.tier() ? this.translate.instant(`PROFILE.TIERS.${this.tier()}`) : '',
      role: this.translate.instant(`PROFILE.ROLES.${role}`),
      mean: a.rank === null ? '' : this.statValue(a.stat, a.rank),
    };
    const lower = STATS[a.stat].lowerIsBetter;
    if (!strength && a.value !== null && a.rank !== null && (lower ? a.value > a.rank : a.value < a.rank)) {
      return this.translate.instant(lower ? 'PROFILE.VERDICT_ABOVE_MEAN' : 'PROFILE.VERDICT_BELOW_MEAN', params);
    }
    return this.translate.instant('PROFILE.VERDICT_PERCENTILE', params);
  }

  /** Tooltip of a recent form box: result, champion, KDA and duration. */
  protected formTip(g: SeasonRow): string {
    return this.translate.instant('PROFILE.FORM_TIP', {
      result: this.translate.instant(`PROFILE.RESULT.${g.w === 1 ? 'win' : g.w === 0 ? 'loss' : 'remake'}`),
      champion: this.ui.championName(g.c),
      kda: `${g.k}/${g.d}/${g.a}`,
      duration: this.ui.duration(g.dur),
    });
  }

  /** Opens a game of the recent form in the history and scrolls to it. */
  protected openMatch(id: string): void {
    this.expanded.set(id);
    if (!this.browser) return;
    setTimeout(() => {
      const el = document.getElementById(`match-${id}`);
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      el?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      el?.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
    });
  }

  /** Win rate badge: green above 52 %, pink under 48 %, neutral between. */
  protected winRateClass(rate: number): string {
    return rate > 0.52 ? 'is-good' : rate < 0.48 ? 'is-low' : 'is-even';
  }

  protected queueLabel(queue: number | null | undefined): string {
    return queueKey(queue);
  }

  protected liveMinutesOf(start: number): number {
    return Math.max(0, Math.floor((this.now() - start) / 60000));
  }

  protected livePlayers(g: LiveGame, team: number): NonNullable<LiveGame['players']> {
    return (g.players ?? []).filter((p) => p.team === team);
  }

  /** Profile link of a live game player (`riotId` "Pseudo#TAG"). */
  protected liveLink(riotId: string | null): string | null {
    const id = riotId ? parseRiotIdInput(riotId) : null;
    return id ? this.profileLink(id.gameName, id.tagLine) : null;
  }
}
