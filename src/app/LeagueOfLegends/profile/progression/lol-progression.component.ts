import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PUBLIC_FLAGS } from '../../../core/public-flags';
import { ChampionDataService } from '../../../core/data/champion-data.service';
import { RouteContextService } from '../../../core/route-context.service';
import { matchupPath } from '../../matchups/matchups-url';
import { RadarAxisView, RadarChartComponent } from '../profile-charts.component';
import { movingAverage } from '../profile-metrics';
import { LolProfileApi, ProfileError, ProgressionAnswer } from '../profile-api.service';
import { ProfileErrorCode, RankedEntry, Tier } from '../profile-types';
import { ProfileUi } from '../profile-ui';
import { Cell } from './progression-calc';
import {
  MapZones,
  RoleRefs,
  Target,
  ROLE_SLUGS,
  VIEW_STORAGE_KEY,
  deathsByZone,
  defaultReference,
  firstLast,
  isBetter,
  mapPosition,
  nextTarget,
  priorities,
  prosVisible,
  referenceValue,
  resolveView,
  roleFromSlug,
  statPercentile,
  zoneOf,
} from './progression-refs';
import { LOL_ROLES, LolRole, PROGRESSION_SETTINGS, ROLE_STATS, STATS, StatKey } from './role-stats.config';

type Period = 20 | 50 | 'season';
type RefKind = 'rank' | 'challenger' | 'pros';
const PERIOD_PARAM: Record<string, Period> = { '20': 20, '50': 50, saison: 'season' };
const PERIOD_SLUG: Record<string, string> = { '20': '20', '50': '50', season: 'saison' };
const ROLE_ICON: Record<LolRole, string> = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'adc', UTILITY: 'support' };
/** The progression is asked again after this many new timelines (progressive display). */
const REFRESH_EVERY = 10;

/**
 * « Progression » tab of the LoL profile (`?onglet=progression`), loaded on demand (@defer in the profile page).
 * Data: /api/lol/progression (computed on the server), the page only fetches what is missing (matches, timelines) and
 * asks again. References: public/data/lol/refs (tools/lol-stats). Filters in the URL: role, periode, file, vue.
 */
@Component({
  selector: 'app-lol-progression',
  standalone: true,
  imports: [TranslateModule, RouterLink, RadarChartComponent],
  templateUrl: './lol-progression.component.html',
  styleUrl: './lol-progression.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LolProgressionComponent {
  readonly region = input.required<string>();
  readonly puuid = input.required<string>();
  readonly ranked = input.required<{ solo: RankedEntry | null; flex: RankedEntry | null }>();
  readonly ui = input.required<ProfileUi>();
  readonly version = input<string | null>(null);
  /** Bumped by « Update »: everything is asked again. */
  readonly reloadKey = input(0);

  private readonly api = inject(LolProfileApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly championsData = inject(ChampionDataService);
  protected readonly ctx = inject(RouteContextService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly roles = LOL_ROLES;
  protected readonly roleIcon = ROLE_ICON;
  protected readonly periods: readonly Period[] = [20, 50, 'season'];
  protected readonly settings = PROGRESSION_SETTINGS;
  protected readonly Math = Math;

  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly roleParam = computed<LolRole | null>(() => roleFromSlug(this.query().get('role')));
  protected readonly period = computed<Period>(() => PERIOD_PARAM[this.query().get('periode') ?? ''] ?? 20);
  protected readonly queue = computed<'solo' | 'flex'>(() => (this.query().get('file') === 'flex' ? 'flex' : 'solo'));
  private readonly storedView = signal<string | null>(this.readStoredView());
  protected readonly view = computed(() => resolveView(this.query().get('vue'), this.storedView()));

  protected readonly data = signal<ProgressionAnswer | null>(null);
  protected readonly refs = signal<RoleRefs | null>(null);
  protected readonly zones = signal<MapZones | null>(null);
  protected readonly error = signal<ProfileErrorCode | null>(null);
  protected readonly status = signal<{ kind: 'loading' | 'matches' } | { kind: 'timelines'; done: number; total: number } | { kind: 'busy'; seconds: number } | null>(null);
  /** Season: timelines left out because of the per-request cap (the computation uses the cached ones). */
  protected readonly timelineCap = signal<number | null>(null);

  protected readonly prosActive = computed(() => prosVisible(PUBLIC_FLAGS.proStats, this.refs()));
  private readonly refChoice = signal<RefKind | null>(null);
  protected readonly refKind = computed<RefKind>(() => {
    const c = this.refChoice();
    if (c === 'pros' && !this.prosActive()) return defaultReference(false);
    if (c === 'rank' && !this.tier()) return 'challenger';
    return c ?? defaultReference(this.prosActive());
  });
  protected readonly trendChoice = signal<StatKey | null>(null);
  protected readonly deathFilter = signal<'all' | 'early' | 'late'>('all');
  protected readonly activeBar = signal<StatKey | null>(null);

  protected readonly tier = computed<Tier | null>(() => this.ranked()[this.queue()]?.tier ?? null);
  protected readonly role = computed<LolRole | null>(() => this.data()?.role ?? null);
  protected readonly lang = computed(() => this.ctx.lang());
  protected readonly target = computed<Target | null>(() => nextTarget(this.tier(), this.prosActive()));

  protected readonly tierName = computed(() => (this.tier() ? this.translate.instant(`PROFILE.TIERS.${this.tier()}`) : ''));
  protected readonly targetName = computed(() => {
    const t = this.target();
    this.lang();
    if (!t) return '';
    if (t.kind === 'pros') return this.translate.instant('PROFILE.PROG.PROS');
    if (t.kind === 'challenger-top') return this.translate.instant('PROFILE.PROG.CHALLENGER_TOP');
    return this.translate.instant(`PROFILE.TIERS.${t.tier}`);
  });

  /** One line per stat of the role: player, references, percentiles. */
  protected readonly rows = computed(() => {
    const d = this.data();
    const role = this.role();
    const refs = this.refs();
    if (!d || !role) return [];
    const tier = this.tier();
    const ref = (stat: StatKey, kind: RefKind): number | null =>
      kind === 'rank' ? (tier ? referenceValue(refs, role, stat, { kind: 'tier', tier }) : null) : referenceValue(refs, role, stat, kind === 'pros' ? { kind: 'pros' } : { kind: 'challenger' });
    return ROLE_STATS[role].map(({ stat, weight }) => {
      const value = d.stats[stat]?.mean ?? null;
      const refStat = refs?.roles[role]?.stats[stat];
      const pct = (v: number | null) => (v === null ? null : statPercentile(stat, v, refStat, refs?.quantiles ?? []));
      const rank = ref(stat, 'rank');
      const challenger = ref(stat, 'challenger');
      const pros = this.prosActive() ? ref(stat, 'pros') : null;
      const versus = this.prosActive() ? pros : challenger;
      return {
        stat,
        weight,
        value,
        n: d.stats[stat]?.n ?? 0,
        pct: pct(value),
        rank,
        rankPct: pct(rank),
        challenger,
        challengerPct: pct(challenger),
        pros,
        prosPct: pct(pros),
        gap: value !== null && versus !== null ? value - versus : null,
        gapBetter: value !== null && versus !== null ? isBetter(stat, value, versus) : false,
      };
    });
  });

  /** Radar: the player's percentiles and the chosen reference's. */
  protected readonly radarAxes = computed<RadarAxisView[]>(() => {
    const kind = this.refKind();
    return this.rows().map((r) => {
      const refValue = kind === 'rank' ? r.rank : kind === 'pros' ? r.pros : r.challenger;
      const refPct = kind === 'rank' ? r.rankPct : kind === 'pros' ? r.prosPct : r.challengerPct;
      return {
        key: r.stat,
        name: this.label(r.stat),
        value: r.value === null ? '—' : this.fmt(r.stat, r.value),
        pct: r.pct ?? 0,
        pctText: r.pct === null ? '—' : this.ui().ordinal(r.pct),
        refValue: refValue === null ? '—' : this.fmt(r.stat, refValue),
        refPct: refPct ?? 0,
        refPctText: refPct === null ? '—' : this.ui().ordinal(refPct),
        missing: r.pct === null,
      };
    });
  });
  /** The reference polygon is drawn only when the 6 axes exist. */
  protected readonly refComplete = computed(() => {
    const kind = this.refKind();
    return this.rows().every((r) => (kind === 'rank' ? r.rankPct : kind === 'pros' ? r.prosPct : r.challengerPct) !== null);
  });
  protected readonly refName = computed(() => {
    this.lang();
    const kind = this.refKind();
    return kind === 'rank' ? this.translate.instant('PROFILE.RANK_AVG', { tier: this.tierName() }) : this.translate.instant(kind === 'pros' ? 'PROFILE.PROG.PROS' : 'PROFILE.PROG.CHALLENGER');
  });

  protected readonly priorityList = computed(() => {
    const d = this.data();
    const role = this.role();
    return d && role ? priorities(role, d.stats, this.refs(), this.target()) : [];
  });

  /** Deaths before 15 min of the target (lane block). */
  protected readonly deaths15Target = computed(() => {
    const role = this.role();
    const target = this.target();
    return role && target ? referenceValue(this.refs(), role, 'deaths15', target) : null;
  });

  protected readonly trendStats = computed(() => (this.role() ? ROLE_STATS[this.role()!].slice(0, 4).map((s) => s.stat) : []));
  protected readonly trendStat = computed(() => {
    const c = this.trendChoice();
    return c && this.trendStats().includes(c) ? c : (this.trendStats()[0] ?? null);
  });
  /** Trend: 5-game moving average of the chosen stat, references of the rank and of the target. */
  protected readonly trend = computed(() => {
    const d = this.data();
    const stat = this.trendStat();
    const role = this.role();
    if (!d || !stat || !role) return null;
    const values = d.series.map((g) => g.s[stat]).filter((v): v is number => v !== undefined);
    if (values.length < 2) return null;
    const avg = movingAverage(values, 5);
    const tier = this.tier();
    const rank = tier ? referenceValue(this.refs(), role, stat, { kind: 'tier', tier }) : null;
    const target = this.target() ? referenceValue(this.refs(), role, stat, this.target()!) : null;
    const lines = [rank, target].filter((v): v is number => v !== null);
    const min = Math.min(...avg, ...lines);
    const max = Math.max(...avg, ...lines);
    const pad = (max - min) * 0.1 || Math.abs(max) * 0.1 || 1;
    const lo = min - pad;
    const hi = max + pad;
    const x = (i: number) => (avg.length > 1 ? (i * 600) / (avg.length - 1) : 300);
    const y = (v: number) => 150 - ((v - lo) / (hi - lo)) * 140;
    const fl = firstLast(values, 10)!;
    return {
      stat,
      games: values.length,
      path: avg.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '),
      area: `M0,150 ${avg.map((v, i) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} L600,150 Z`,
      last: { x: x(avg.length - 1), y: y(avg[avg.length - 1]!) },
      rank: rank === null ? null : { y: y(rank), value: rank },
      target: target === null ? null : { y: y(target), value: target },
      first: fl.first,
      lastMean: fl.last,
      better: isBetter(stat, fl.last, fl.first),
      flat: fl.last === fl.first,
      n: Math.min(10, Math.floor(values.length / 2)),
    };
  });

  protected readonly deathPoints = computed(() => {
    const d = this.data();
    const f = this.deathFilter();
    return (d?.deaths ?? []).filter((p) => (f === 'all' ? true : f === 'early' ? p[2] < 15 : p[2] >= 15));
  });
  protected readonly deathZones = computed(() => {
    const z = this.zones();
    return z ? deathsByZone(this.deathPoints(), z) : [];
  });
  protected readonly mapUrl = computed(() => (this.version() ? `https://ddragon.leagueoflegends.com/cdn/${this.version()}/img/map/map11.png` : null));

  protected readonly constanceCells = computed(() => {
    const c = this.data()?.constance;
    return c ?? null;
  });

  private loadToken = 0;

  constructor() {
    effect(() => {
      const key = [this.region(), this.puuid(), this.queue(), this.period(), this.roleParam(), this.reloadKey()];
      if (!this.browser || !key[1]) return;
      untracked(() => void this.load());
    });
    if (this.browser) {
      void this.api.refs().then((r) => this.refs.set(r));
      void this.api.mapZones().then((z) => this.zones.set(z));
      void this.championsData.loadIndex().catch(() => null);
    }
  }

  /** Asks the server, fetches what is missing (matches, then timelines of the role's games), asks again. */
  private async load(): Promise<void> {
    const token = ++this.loadToken;
    const alive = () => token === this.loadToken;
    const ask = () => this.api.progression(this.region(), this.puuid(), this.queue(), this.period(), this.roleParam());
    this.error.set(null);
    this.timelineCap.set(null);
    this.status.set({ kind: 'loading' });
    try {
      let d = await ask();
      if (!alive()) return;
      this.data.set(d);
      if (d.missing.matches.length) {
        this.status.set({ kind: 'matches' });
        const r = await this.api.matches(this.region(), this.puuid(), d.missing.matches, true);
        if (!alive()) return;
        if (r.retryAfter && r.missing.length) return this.waitAndRetry(r.retryAfter, token);
        d = await ask();
        if (!alive()) return;
        this.data.set(d);
      }
      let todo = d.missing.timelines;
      if (this.period() === 'season' && todo.length > PROGRESSION_SETTINGS.seasonTimelineCap) {
        this.timelineCap.set(todo.length - PROGRESSION_SETTINGS.seasonTimelineCap);
        todo = todo.slice(0, PROGRESSION_SETTINGS.seasonTimelineCap);
      }
      if (todo.length) {
        const total = todo.length;
        this.status.set({ kind: 'timelines', done: 0, total });
        let asked = 0;
        const r = await this.api.timelines(this.region(), todo, (done) => {
          if (!alive()) return;
          this.status.set({ kind: 'timelines', done, total });
          if (done - asked >= REFRESH_EVERY) {
            asked = done;
            void ask().then((x) => alive() && this.data.set(x));
          }
        });
        if (!alive()) return;
        d = await ask();
        if (!alive()) return;
        this.data.set(d);
        if (r.retryAfter && r.missing.length) return this.waitAndRetry(r.retryAfter, token);
      }
      this.status.set(null);
    } catch (e) {
      if (!alive()) return;
      const err = e instanceof ProfileError ? e : new ProfileError('unavailable');
      if (err.code === 'busy') return this.waitAndRetry(err.retryAfter ?? 5, token);
      this.error.set(err.code);
      this.status.set(null);
    }
  }

  private waitAndRetry(seconds: number, token: number): void {
    this.status.set({ kind: 'busy', seconds });
    setTimeout(() => token === this.loadToken && void this.load(), seconds * 1000);
  }

  // ---------- Filters (URL) ----------

  protected setParam(name: string, value: string | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { [name]: value }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected setRole(role: LolRole): void {
    this.setParam('role', ROLE_SLUGS[role]);
  }

  protected setPeriod(p: Period): void {
    this.setParam('periode', p === 20 ? null : PERIOD_SLUG[String(p)]!);
  }

  protected setQueue(q: string): void {
    this.setParam('file', q === 'flex' ? 'flex' : null);
  }

  protected setView(v: 'radar' | 'barres'): void {
    this.storedView.set(v);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, v);
    } catch {
      // storage refused (private mode): the URL still carries the view
    }
    this.setParam('vue', v === 'radar' ? null : v);
  }

  protected setRef(kind: RefKind): void {
    this.refChoice.set(kind);
  }

  private readStoredView(): string | null {
    if (!this.browser) return null;
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  // ---------- Formats ----------

  protected label(stat: StatKey): string {
    return STATS[stat].label[this.lang() === 'fr' ? 'fr' : 'en'];
  }

  protected description(stat: StatKey): string {
    return STATS[stat].description[this.lang() === 'fr' ? 'fr' : 'en'];
  }

  protected fmt(stat: StatKey, v: number): string {
    const f = STATS[stat].format;
    return f.percent ? this.ui().pct(v, f.digits) : this.ui().num(v, f.digits);
  }

  /** Gap to a reference, signed, in the stat's format (points for a percentage). */
  protected gap(stat: StatKey, v: number): string {
    const f = STATS[stat].format;
    return f.percent ? `${this.ui().signed(v * 100, f.digits)} pt` : this.ui().signed(v, f.digits);
  }

  protected lowerIsBetter(stat: StatKey): boolean {
    return STATS[stat].lowerIsBetter;
  }

  protected rate(c: Cell): string {
    return this.ui().pct(c.wins / Math.max(1, c.games));
  }

  protected visible(c: Cell): boolean {
    return c.games >= PROGRESSION_SETTINGS.minCellGames;
  }

  protected periodLabel(p: Period): string {
    return p === 'season' ? 'PROFILE.PROG.PERIOD_SEASON' : 'PROFILE.PROG.PERIOD_LAST';
  }

  protected point(p: [number, number, number, 0 | 1]): { left: number; top: number } {
    const z = this.zones();
    return z ? mapPosition(p[0], p[1], z.bounds) : { left: 0, top: 0 };
  }

  protected zoneName(zone: string): string {
    return this.translate.instant(`PROFILE.PROG.ZONES.${zone}`);
  }

  /** « 72 % of your deaths before 15 min happen in the bot lane », from the most frequent zone. */
  protected readonly deathSummary = computed(() => {
    this.lang();
    const zones = this.deathZones();
    const total = this.deathPoints().length;
    if (!total || !zones.length) return null;
    return this.translate.instant(`PROFILE.PROG.DEATHS_SUMMARY_${this.deathFilter().toUpperCase()}`, {
      pct: this.ui().pct(zones[0]!.count / total),
      zone: this.zoneName(zones[0]!.zone),
    });
  });

  protected deathLabel(): string {
    const parts = this.deathZones().map((z) => `${this.zoneName(z.zone)} : ${z.count}`);
    return this.translate.instant('PROFILE.PROG.DEATHS_LABEL', { count: this.deathPoints().length, zones: parts.join(', ') });
  }

  /** Link to the matchup page of the site for this duel. */
  protected matchupLink(mine: number, opponent: number): string | null {
    const index = this.championsData.index();
    const slugOf = (id: number) => {
      const key = this.ui().championKey(id);
      return (key && index?.champions.find((c) => c.ddragonId === key)?.slug) || null;
    };
    const me = slugOf(mine);
    const vs = slugOf(opponent);
    return vs ? this.ctx.link(matchupPath({ me, vs })) : null;
  }

  protected zoneOf = zoneOf;
}
