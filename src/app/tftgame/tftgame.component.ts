import { injectPageSeo } from '../core/seo.service';
import { ImgFallbackPipe, SrcsetPipe } from '../core/images/image-utils';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { startWith, switchMap } from 'rxjs';
import { GuideBulletsComponent, keys } from '../LeagueOfLegends/guide-shared/guide-blocks';
import { formatInt } from '../LeagueOfLegends/builds/build-utils';
import { LeadPipe, ParagraphsPipe } from '../LeagueOfLegends/guide-shared/guide-text';
import { RouteContextService } from '../core/route-context.service';
import { Lang } from '../core/site.config';
import { SafeHtmlPipe } from '../safe-html.pipe';
import { CalloutComponent } from '../shared/ui/callout.component';
import { GuideLayoutComponent, TocEntry } from '../shared/ui/guide-layout/guide-layout.component';
import { TftCatalog, TftDataService } from '../tft/tft-data.service';
import { TftChampComponent, TftItemComponent, TftTraitComponent, costColor } from '../tft/ui/tft-ui.components';
import { GUIDE_IMG, GameIconComponent } from './game-icon.component';
import { GuidePlacementComponent } from './guide-placement.component';
import { GuideRoundsComponent } from './guide-rounds.component';
import { GuideScoreboardComponent } from './guide-scoreboard.component';
import { GuideShopComponent } from './guide-shop.component';
import { GUIDE_VIDEO_ID, GuideVideoComponent } from './guide-video.component';
import { HealthBudgetComponent } from './health-budget.component';
import { TFT_GUIDE, advisedLevel, championsSeen } from './tft-guide.data';

const SECTIONS: { id: string; key: string; level: 1 | 2; marker?: string }[] = [
  { id: 'WhatIsTFT', key: 'TFT.TITLE0', level: 1, marker: '01' },
  { id: 'Structure', key: 'TFT.TITLE1', level: 1, marker: '02' },
  { id: 'Structure_Damage', key: 'TFTGUIDE.DAMAGE.TITLE', level: 2 },
  { id: 'Concepts', key: 'TFT.TITLE2', level: 1, marker: '03' },
  { id: 'Concepts_Champions', key: 'TFT.SUBTITLE3', level: 2 },
  { id: 'Concepts_Combat', key: 'TFTGUIDE.COMBAT.TITLE', level: 2 },
  { id: 'Concepts_Unlocks', key: 'TFTGUIDE.UNLOCKS.TITLE', level: 2 },
  { id: 'Concepts_Objets', key: 'TFT.SUBTITLE4', level: 2 },
  { id: 'Concepts_Synergies', key: 'TFT.SUBTITLE5', level: 2 },
  { id: 'Concepts_Economy', key: 'TFT.SUBTITLE6', level: 2 },
  { id: 'Concepts_Level', key: 'TFTGUIDE.LEVEL.TITLE', level: 2 },
  { id: 'Concepts_Odds', key: 'TFTGUIDE.ODDS.TITLE', level: 2 },
  { id: 'Understand', key: 'TFTGUIDE.UNDERSTAND.TITLE', level: 1, marker: '04' },
  { id: 'Understand_Early', key: 'TFTGUIDE.EARLY.TITLE', level: 2 },
  { id: 'Understand_Plans', key: 'TFTGUIDE.PLANS.TITLE', level: 2 },
  { id: 'Understand_Health', key: 'TFTGUIDE.HEALTH.TITLE', level: 2 },
  { id: 'Understand_Same', key: 'TFTGUIDE.SAME.TITLE', level: 2 },
  { id: 'Understand_Roll', key: 'TFTGUIDE.ROLL.TITLE', level: 2 },
  { id: 'Understand_Pace', key: 'TFTGUIDE.PACE.TITLE', level: 2 },
  { id: 'Understand_Streak', key: 'TFTGUIDE.LOSING.TITLE', level: 2 },
  { id: 'Understand_Flex', key: 'TFTGUIDE.FLEX.TITLE', level: 2 },
  { id: 'Understand_Augments', key: 'TFTGUIDE.AUGMENTS.TITLE', level: 2 },
  { id: 'Understand_Scout', key: 'TFTGUIDE.SCOUT.TITLE', level: 2 },
  { id: 'Understand_Position', key: 'TFTGUIDE.POSITION.TITLE', level: 2 },
  { id: 'Understand_Timeline', key: 'TFTGUIDE.TIMELINE.TITLE', level: 2 },
  { id: 'Mistakes', key: 'TFTGUIDE.MISTAKES.TITLE', level: 1, marker: '05' },
  { id: 'Tips', key: 'TFT.TITLE9', level: 1, marker: '06' },
  { id: 'Routine', key: 'TFTGUIDE.ROUTINE.TITLE', level: 2 },
];

/** Champions of the fight example (ids of the guide's set; shown only while it is the current one). */
const EXAMPLE = { front: ['DA_Annie19', 'DA_Elise19'], back: ['DA_Lux19'], trait: 'DA_IonicSpark19' };
const UNLOCK = { from: 'DA_Annie19', to: 'DA_Tibbers19', item: 'DA_RabadonsDeathcap' };
/** Two recipes per family: [item, component, component]. Same items in every set. */
const RECIPES = [
  { key: 'DAMAGE', icon: 'swords', rows: [['DA_InfinityEdge', 'DA_Component_BFSword', 'DA_Component_SparringGloves'], ['DA_GuinsoosRageblade', 'DA_Component_RecurveBow', 'DA_Component_NeedlesslyLargeRod'], ['DA_RabadonsDeathcap', 'DA_Component_NeedlesslyLargeRod', 'DA_Component_NeedlesslyLargeRod']] },
  { key: 'DEFENCE', icon: 'armor', rows: [['DA_BrambleVest', 'DA_Component_ChainVest', 'DA_Component_ChainVest'], ['DA_DragonsClaw', 'DA_Component_NegatronCloak', 'DA_Component_NegatronCloak'], ['DA_WarmogsArmor', 'DA_Component_GiantsBelt', 'DA_Component_GiantsBelt']] },
];
/** Champions of the placement board, in the order of its places: three tanks, two ranged champions, the carry. */
const PLACEMENT = ['DA_Leona19', 'DA_Garen19', 'DA_Braum19', 'DA_Lux19', 'DA_Ashe19', 'DA_Jinx19'];

/** « 1er janvier 2027 » / « January 1, 2027 ». */
function longDate(iso: string, lang: Lang): string {
  const text = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
  return lang === 'fr' ? text.replace(/^1 /, '1er ') : text;
}

@Component({
  selector: 'app-tftgame',
  standalone: true,
  imports: [SrcsetPipe, ImgFallbackPipe, 
    TranslateModule,
    TftChampComponent,
    TftItemComponent,
    TftTraitComponent,
    GameIconComponent,
    GuideRoundsComponent,
    GuideScoreboardComponent,
    GuideShopComponent,
    GuidePlacementComponent,
    GuideVideoComponent,
    HealthBudgetComponent,
    SafeHtmlPipe,
    GuideLayoutComponent,
    GuideBulletsComponent,
    CalloutComponent,
    LeadPipe,
    ParagraphsPipe,
  ],
  templateUrl: './tftgame.component.html',
  styleUrl: './tftgame.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TFTGameComponent {
  private readonly translate = inject(TranslateService);
  private readonly data = inject(TftDataService);
  private readonly ctx = inject(RouteContextService);

  protected readonly facts = [
    { value: 'TFTPAGE.FACT_PLAYERS_VALUE', label: 'TFTPAGE.FACT_PLAYERS' },
    { value: 'TFTPAGE.FACT_HP_VALUE', label: 'TFTPAGE.FACT_HP' },
    { value: 'TFTPAGE.FACT_TOP4_VALUE', label: 'TFTPAGE.FACT_TOP4' },
  ];
  /** Round phases (TFT.LIST1.CONTENT0…3) with their accent and icon: PvP, carousel, PvP, PvE (picture). */
  protected readonly phases = ['tft', 'gold', 'tft', 'pve'].map((tone, i) => ({ key: `TFT.LIST1.CONTENT${i}`, step: `TFTGUIDE.ROUNDS.S${i}`, tone, icon: ['swords', 'carousel', 'swords', null][i] }));
  protected readonly tiers = TFT_GUIDE.pool.map((p, i) => ({ key: `TFT.LIST3.CONTENT${i}`, cost: p.cost, copies: p.copies, art: TFT_GUIDE.costArt[p.cost] }));
  protected readonly interest = [10, 20, 30, 40, 50].map((gold, i) => ({ gold, bonus: i + 1, last: gold === 50 }));
  protected readonly interestNotes = keys('TFT.LIST6.CONTENT', 0, 1);
  protected readonly tips = keys('TFT.LIST9.CONTENT', 0, 5);

  protected readonly videoId = GUIDE_VIDEO_ID;
  protected readonly guide = TFT_GUIDE;
  protected readonly img = GUIDE_IMG;
  protected readonly costColor = costColor;
  /** Stages whose typical loss is known; widths in % of the longest bar. */
  protected readonly damage = (() => {
    const rows = TFT_GUIDE.damage.flatMap((d) => (d.typicalLoss === null ? [] : [{ stage: d.stage, base: d.base, units: d.typicalLoss - d.base, total: d.typicalLoss }]));
    const max = Math.max(...rows.map((r) => r.total));
    return rows.map((r) => ({ ...r, baseWidth: (r.base / max) * 100, unitsWidth: (r.units / max) * 100 }));
  })();
  protected readonly levels = TFT_GUIDE.levels.map((l) => ({ ...l, cells: l.odds.map((value, i) => ({ value, cost: i + 1, advised: advisedLevel(i + 1) === l.level })) }));
  protected readonly starGold = (() => {
    const max = Math.max(...TFT_GUIDE.threeStarGold.map((r) => r.gold));
    return TFT_GUIDE.threeStarGold.map((r) => ({ ...r, width: (r.gold / max) * 100 }));
  })();
  /** 4-cost champions seen with 30 gold at levels 6 to 8. */
  protected readonly rollSeen = (() => {
    const rows = [6, 7, 8].map((level) => ({ level, seen: championsSeen(4, level, 30) }));
    const max = Math.max(...rows.map((r) => r.seen));
    return rows.map((r) => ({ ...r, width: (r.seen / max) * 100 }));
  })();
  /** Streak rows: « 3 or 4 », « 5 », « 6 or more ». */
  protected readonly streaks = TFT_GUIDE.streakGold.map((s, i, all) => {
    const next = all[i + 1]?.from;
    return { ...s, to: next ? next - 1 : s.from, key: `TFTGUIDE.STREAK.${!next ? 'MORE' : next - s.from > 1 ? 'RANGE' : 'ONE'}` };
  });
  protected readonly unlockSteps = keys('TFTGUIDE.UNLOCKS.S', 0, 2);
  protected readonly unlockNotes = keys('TFTGUIDE.UNLOCKS.N', 0, 2);
  protected readonly early = keys('TFTGUIDE.EARLY.S', 0, 3);
  protected readonly plans = [0, 1, 2].map((i) => `TFTGUIDE.PLANS.P${i}.`);
  protected readonly same = [
    { zone: 'invest', health: 80 },
    { zone: 'stabilise', health: 35 },
    { zone: 'spend', health: 10 },
  ];
  protected readonly augmentRounds = keys('TFTGUIDE.AUGMENTS.S', 0, 3);
  protected readonly timeline = keys('TFTGUIDE.TIMELINE.S', 0, 4);
  protected readonly mistakes = keys('TFTGUIDE.MISTAKES.S', 0, 8);
  protected readonly routine = keys('TFTGUIDE.ROUTINE.S', 0, 4);
  /** Icons and pictures of the lists above, in the same order. */
  protected readonly planIcons = ['reroll', 'xp', 'crown'];
  protected readonly timelineArt = ['minions', 'krugs', 'wolves', 'raptors', 'dragon'];
  protected readonly mistakeIcons = ['sack', 'reroll', 'xp', 'items', 'items', 'traits', 'eye', 'health', 'star'];
  protected readonly tipIcons = ['reroll', 'time', 'eye', 'crown', 'traits', 'coins'];
  protected readonly routineIcons = ['health', 'swords', 'items', 'xp', 'eye'];
  protected readonly sources = [
    { name: 'Riot Games', url: TFT_GUIDE.sources.system },
    { name: 'MetaTFT', url: TFT_GUIDE.sources.odds },
    { name: 'TFTAcademy', url: TFT_GUIDE.sources.tables },
    { name: 'MetaBot.gg', url: TFT_GUIDE.sources.measured },
  ];

  private readonly catalog = signal<TftCatalog | null>(null);
  /** False as soon as the site's set is no longer the one of the guide's figures. */
  protected readonly upToDate = computed(() => (this.catalog()?.data.set ?? TFT_GUIDE.set) === TFT_GUIDE.set);
  /** A 4-cost and a 1-cost champion of the current set, for the star power comparison. */
  protected readonly power = computed(() => [4, 1].map((cost) => ({ cost, champion: this.catalog()?.listed.find((c) => c.cost === cost && c.icon) })));
  /** Fight example, while the guide's set is the current one. */
  protected readonly example = computed(() => {
    const catalog = this.catalog();
    if (!this.upToDate()) return null;
    const pick = (ids: readonly string[]) => ids.map((id) => ({ id, champion: catalog?.champion(id) }));
    return { front: pick(EXAMPLE.front), back: pick(EXAMPLE.back), traitIcon: catalog?.trait(EXAMPLE.trait)?.icon ?? null };
  });

  protected readonly unlockExample = computed(() => {
    const catalog = this.catalog();
    return catalog && this.upToDate() ? { from: catalog.champion(UNLOCK.from), to: catalog.champion(UNLOCK.to), item: catalog.item(UNLOCK.item) } : null;
  });
  protected readonly recipes = computed(() => {
    const catalog = this.catalog();
    return RECIPES.map((g) => ({ ...g, rows: g.rows.map(([id, a, b]) => ({ id, item: catalog?.item(id), a: catalog?.item(a), b: catalog?.item(b) })) }));
  });
  /** Trait of the fight example, with its tiers and its champions. */
  protected readonly synergy = computed(() => {
    const catalog = this.catalog();
    const trait = this.upToDate() ? catalog?.trait(EXAMPLE.trait) : undefined;
    return catalog && trait ? { trait, champions: catalog.championsOfTrait(trait.id) } : null;
  });
  /** Empty after a set change: the board then shows the roles only. */
  protected readonly placement = computed(() => (this.upToDate() ? PLACEMENT.map((id) => this.catalog()?.champion(id)) : []));

  protected readonly pct = (v: number) => (this.ctx.lang() === 'fr' ? `${v}\u00a0%` : `${v}%`);
  protected readonly dec = (v: number, digits?: number) => {
    const text = digits === undefined ? String(v) : v.toFixed(digits);
    return this.ctx.lang() === 'fr' ? text.replace('.', ',') : text;
  };
  /** Figures inserted in the texts (every number of the guide data quoted in a sentence). */
  protected readonly fig = computed(() => {
    const lang = this.ctx.lang();
    const level = (n: number) => TFT_GUIDE.levels.find((l) => l.level === n)!;
    const loss = (stage: number) => TFT_GUIDE.damage.find((d) => d.stage === stage)!.typicalLoss!;
    const sum = (key: 'champions' | 'locked') => TFT_GUIDE.pool.reduce((n, p) => n + p[key], 0);
    return {
      set: TFT_GUIDE.set,
      date: longDate(TFT_GUIDE.verifiedOn, lang),
      total: sum('champions'),
      locked: sum('locked'),
      floor: this.pct(TFT_GUIDE.unlockedFloor),
      odds47: this.pct(level(7).odds[3]),
      odds48: this.pct(level(8).odds[3]),
      xp9: level(8).xpToNext,
      find48: this.pct(TFT_GUIDE.findThirdCopy.find((r) => r.cost === 4 && r.level === 8 && !r.taken)!.gold30),
      loss4: loss(4),
      five2: 5 * loss(2),
      five3: 5 * loss(3),
      streakTop4: this.pct(TFT_GUIDE.lossStreak.top4),
      streakLast: this.pct(TFT_GUIDE.lossStreak.last),
      n3: formatInt(TFT_GUIDE.top4Samples.afterStage3, lang),
      n4: formatInt(TFT_GUIDE.top4Samples.afterStage4, lang),
    };
  });

  private readonly labels = toSignal(
    this.translate.onLangChange.pipe(
      startWith(null),
      switchMap(() => this.translate.get(SECTIONS.map((s) => s.key)))
    ),
    { initialValue: {} as Record<string, string> }
  );

  constructor() {
    injectPageSeo(() => ({ titleKey: 'SEO.TFT_TITLE', descriptionKey: 'SEO.TFT_DESC', params: { set: TFT_GUIDE.set }, image: '/assets/img/site/bkgContent_Tft.webp' }));
    effect(() => {
      const lang = this.ctx.lang();
      untracked(() => void this.data.catalog(lang).then((c) => this.catalog.set(c)));
    });
  }

  protected readonly toc = computed<TocEntry[]>(() =>
    SECTIONS.map((s) => ({ id: s.id, level: s.level, marker: s.marker, label: this.labels()[s.key] ?? '' }))
  );
}
