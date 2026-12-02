import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { radarPoint, tileScale } from './profile-metrics';

// Charts of the profiles. Colours: --chart-* and --result-* tokens (src/styles/_tokens.scss); colour marks only
// points, lines and polygons, the texts keep the text colours.

/** Thin win rate ring: neutral track, wins arc, tick at 50 % (bottom), rate and « wins » in the middle. */
@Component({
  selector: 'app-win-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'label()' },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 100 100" aria-hidden="true">
      <circle class="track" cx="50" cy="50" r="44" />
      @if (value() > 0) {
        <circle class="arc" cx="50" cy="50" r="44" [attr.stroke-dasharray]="dash()" transform="rotate(-90 50 50)" />
      }
      <line class="half" x1="50" y1="89" x2="50" y2="99" />
    </svg>
    <span class="text"
      ><b>{{ text() }}</b><span class="sub">{{ sub() }}</span></span
    >
  `,
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
    }
    svg {
      display: block;
    }
    circle {
      fill: none;
      stroke-width: 6;
    }
    .track {
      stroke: var(--color-surface-raised);
    }
    .arc {
      stroke: var(--result-win);
      stroke-linecap: round;
      transition: stroke-dasharray var(--duration-card) var(--ease-out);
    }
    .half {
      stroke: var(--color-text);
      stroke-width: 2;
    }
    .text {
      position: absolute;
      display: grid;
      justify-items: center;
      line-height: 1.05;
    }
    b {
      font: 800 var(--win-ring-font, 17px) var(--font-numeric);
      font-variant-numeric: tabular-nums;
    }
    .sub {
      font-size: 10px;
      color: var(--color-text-muted);
    }
    @media (prefers-reduced-motion: reduce) {
      .arc {
        transition: none;
      }
    }
  `,
})
export class WinRingComponent {
  readonly value = input.required<number>();
  readonly text = input.required<string>();
  readonly sub = input.required<string>();
  readonly label = input.required<string>();
  readonly size = input(72);
  protected readonly dash = computed(() => {
    const c = 2 * Math.PI * 44;
    return `${Math.max(0, Math.min(1, this.value())) * c} ${c}`;
  });
}

/** One axis of the radar, texts already formatted. `pct`/`refPct`: 0–100. */
export interface RadarAxisView {
  key: string;
  name: string;
  value: string;
  pct: number;
  pctText: string;
  refValue: string;
  refPct: number;
  refPctText: string;
  /** No value for the player on this axis (« — »): no dot, and no polygon. */
  missing?: boolean;
}

const VIEW = { x: -175, y: -150, w: 350, h: 300 };
const LABEL_RADIUS = 110;

/**
 * Clean radar: the player (filled polygon, dots) and ONE reference (solid outline for Challenger and pros, dashed for
 * the rank mean). Discreet grid, dashed median ring (50), labels in HTML around the SVG (stable text size). Each label
 * is a button: hover or focus shows the values and percentiles of the player and of the reference.
 */
@Component({
  selector: 'app-radar-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="plot">
      <svg [attr.viewBox]="viewBox" role="img" [attr.aria-label]="label()">
        <polygon class="bg" [attr.points]="ring(100)" />
        @for (r of [25, 75, 100]; track r) {
          <polygon class="grid" [attr.points]="ring(r)" />
        }
        @for (a of axes(); track a.key; let i = $index) {
          <line class="grid" x1="0" y1="0" [attr.x2]="pt(i, 100).x" [attr.y2]="pt(i, 100).y" />
        }
        <polygon class="median" [attr.points]="ring(50)" />
        @if (showRef()) {
          <polygon class="ref" [class.ref--dashed]="refKind() === 'rank'" [attr.data-kind]="refKind()" [attr.points]="shape('refPct')" />
        }
        @if (complete()) {
          <polygon class="me" [attr.points]="shape('pct')" />
        }
        @for (a of axes(); track a.key; let i = $index) {
          @if (!a.missing) {
          <circle class="me-dot" [class.is-active]="active() === i" [attr.r]="active() === i ? 5 : 3.5" [attr.cx]="pt(i, a.pct).x" [attr.cy]="pt(i, a.pct).y" />
          <circle class="hit" r="14" [attr.cx]="pt(i, a.pct).x" [attr.cy]="pt(i, a.pct).y" (pointerenter)="active.set(i)" (pointerleave)="active.set(null)" />
          }
        }
      </svg>
      @for (a of axes(); track a.key; let i = $index) {
        <button
          type="button"
          class="axis"
          [style.left.%]="leftOf(i, labelRadius)"
          [style.top.%]="topOf(i, labelRadius)"
          [style.transform]="anchor(i)"
          [attr.aria-label]="a.name + ' — ' + meName() + ' ' + a.value + ', ' + a.pctText + ' · ' + refName() + ' ' + a.refValue + ', ' + a.refPctText"
          (focus)="active.set(i)"
          (blur)="active.set(null)"
          (pointerenter)="active.set(i)"
          (pointerleave)="active.set(null)"
        >
          <span class="axis__name">{{ a.name }}</span>
          <span class="axis__value"
            ><b>{{ a.value }}</b> · {{ a.pctText }}</span
          >
        </button>
      }
      @if (active() !== null) {
        @let a = axes()[active()!];
        @if (a) {
          <div class="tip" aria-hidden="true" [style.left.%]="leftOf(active()!, a.pct)" [style.top.%]="topOf(active()!, a.pct)">
            <span class="tip__row"><i class="key key--me"></i>{{ meName() }} <b>{{ a.value }}</b> · {{ a.pctText }}</span>
            <span class="tip__row"><i class="key" [attr.data-kind]="refKind()"></i>{{ refName() }} <b>{{ a.refValue }}</b> · {{ a.refPctText }}</span>
          </div>
        }
      }
    </div>
    <p class="legend">
      <span><i class="key key--me"></i>{{ meName() }}</span>
      @if (showRef()) {
        <span><i class="key" [attr.data-kind]="refKind()"></i>{{ refName() }}</span>
      }
      <span><i class="key key--median"></i>{{ medianName() }}</span>
    </p>
  `,
  styles: `
    :host {
      display: block;
    }
    .plot {
      position: relative;
      padding: 8px 0;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .bg {
      fill: color-mix(in srgb, var(--chart-me) 5%, transparent);
    }
    .grid {
      fill: none;
      stroke: var(--color-line);
      stroke-width: 1;
    }
    .median {
      fill: none;
      stroke: var(--color-line-strong);
      stroke-width: 1.4;
      stroke-dasharray: 4 4;
    }
    .ref {
      fill: none;
      stroke-width: 1.8;
      stroke: var(--chart-challenger);
      &[data-kind='rank'] {
        stroke: var(--chart-rank);
      }
      &[data-kind='pro'] {
        stroke: var(--chart-pro);
      }
      &--dashed {
        stroke-dasharray: 5 4;
      }
    }
    .me {
      fill: color-mix(in srgb, var(--chart-me) 35%, transparent);
      stroke: var(--chart-me);
      stroke-width: 2.4;
      stroke-linejoin: round;
    }
    .me-dot {
      fill: var(--chart-me);
      stroke: var(--color-surface);
      stroke-width: 1.5;
      transition: r var(--duration-color);
    }
    .hit {
      fill: transparent;
    }
    .axis {
      position: absolute;
      display: grid;
      gap: 1px;
      max-width: 96px;
      padding: 2px 4px;
      border: 0;
      border-radius: var(--radius-tag);
      background: none;
      color: var(--color-text-secondary);
      font: 600 12px/1.2 var(--font-body);
      text-align: center;
      cursor: default;
    }
    .axis:focus-visible {
      outline: none;
      box-shadow: var(--focus-ring);
    }
    .axis__value {
      font-size: 11px;
      font-weight: 500;
      color: var(--color-text-subtle);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      b {
        font-weight: 700;
        color: var(--color-text);
      }
    }
    .tip {
      position: absolute;
      z-index: 2;
      display: grid;
      gap: 2px;
      padding: 6px 10px;
      border-radius: var(--radius-control-sm);
      background: var(--color-surface-active);
      border: 1px solid var(--color-line-strong);
      font-size: 12px;
      color: var(--color-text-secondary);
      white-space: nowrap;
      transform: translate(-50%, calc(-100% - 10px));
      pointer-events: none;
      b {
        color: var(--color-text);
      }
    }
    .tip__row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px 14px;
      margin-top: 6px;
      font-size: 12px;
      color: var(--color-text-muted);
      span {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
    }
    .key {
      display: inline-block;
      width: 14px;
      height: 0;
      border-top: 2px solid var(--chart-challenger);
      &[data-kind='rank'] {
        border-top: 2px dashed var(--chart-rank);
      }
      &[data-kind='pro'] {
        border-top-color: var(--chart-pro);
      }
      &--me {
        width: 10px;
        height: 10px;
        border: 0;
        border-radius: 2px;
        background: var(--chart-me);
      }
      &--median {
        border-top: 1.5px dashed var(--color-line-strong);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .me-dot {
        transition: none;
      }
    }
  `,
})
export class RadarChartComponent {
  readonly axes = input.required<RadarAxisView[]>();
  readonly label = input.required<string>();
  readonly meName = input.required<string>();
  readonly refName = input.required<string>();
  readonly refKind = input<'rank' | 'challenger' | 'pro'>('rank');
  readonly medianName = input.required<string>();
  /** The reference polygon is drawn only when the reference has its 6 axes. */
  readonly showRef = input(true);
  protected readonly complete = computed(() => this.axes().every((a) => !a.missing));
  protected readonly active = signal<number | null>(null);
  protected readonly viewBox = `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`;
  protected readonly labelRadius = LABEL_RADIUS;

  protected pt(i: number, pct: number): { x: number; y: number } {
    return radarPoint(i, this.axes().length, pct);
  }

  protected ring(pct: number): string {
    return this.axes()
      .map((_, i) => `${this.pt(i, pct).x},${this.pt(i, pct).y}`)
      .join(' ');
  }

  protected shape(key: 'pct' | 'refPct'): string {
    return this.axes()
      .map((a, i) => `${this.pt(i, a[key]).x},${this.pt(i, a[key]).y}`)
      .join(' ');
  }

  /** Position in % of the box; `pct` > 100 places the labels outside the outer ring. */
  protected leftOf(i: number, pct: number): number {
    return ((this.pt(i, pct).x - VIEW.x) / VIEW.w) * 100;
  }

  protected topOf(i: number, pct: number): number {
    return ((this.pt(i, pct).y - VIEW.y) / VIEW.h) * 100;
  }

  /** Labels grow away from the chart: up for the top axis, left for the left ones, etc. */
  protected anchor(i: number): string {
    const { x, y } = this.pt(i, 100);
    const tx = Math.abs(x) < 1 ? '-50%' : x > 0 ? '0%' : '-100%';
    const ty = Math.abs(x) < 1 ? (y < 0 ? '-100%' : '0%') : '-50%';
    return `translate(${tx}, ${ty})`;
  }
}

/** One game of a stat tile (oldest first): value and tooltip text. */
export interface TrendPoint {
  value: number;
  tip: string;
}

const W = 240;
const H = 72;
const PAD = 5;

/**
 * Stat tile chart: a grey dot per game, the moving average (--chart-me, dot on the last value), the rank mean
 * (dashed) and the rank P25–P75 band. Hover, or focus then arrow keys: vertical line and tooltip of the game.
 */
@Component({
  selector: 'app-stat-trend',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    tabindex: '0',
    role: 'img',
    '[attr.aria-label]': 'label()',
    '(keydown)': 'onKey($event)',
    '(focus)': 'active.set(points().length - 1)',
    '(blur)': 'active.set(null)',
  },
  template: `
    <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" aria-hidden="true" (pointermove)="onMove($event)" (pointerleave)="active.set(null)">
      @if (band(); as b) {
        <rect class="band" [attr.x]="0" [attr.width]="w" [attr.y]="y(b.hi)" [attr.height]="Math.max(0, y(b.lo) - y(b.hi))" />
      }
      @if (mean() !== null) {
        <line class="mean" x1="0" [attr.x2]="w" [attr.y1]="y(mean()!)" [attr.y2]="y(mean()!)" />
      }
      @if (active() !== null) {
        <line class="cursor" [attr.x1]="x(active()!)" [attr.x2]="x(active()!)" y1="0" [attr.y2]="h" />
      }
      @for (p of points(); track $index) {
        <circle class="dot" [class.is-active]="active() === $index" [attr.r]="active() === $index ? 3 : 2" [attr.cx]="x($index)" [attr.cy]="y(p.value)" />
      }
      <polyline class="avg" [attr.points]="avgLine()" />
      @if (average().length) {
        <circle class="avg-end" r="3.2" [attr.cx]="x(average().length - 1)" [attr.cy]="y(average()[average().length - 1]!)" />
      }
    </svg>
    @if (active() !== null && points()[active()!]; as p) {
      <span class="tip" [class.tip--start]="x(active()!) < w * 0.25" [class.tip--end]="x(active()!) > w * 0.75" [style.left.%]="(x(active()!) / w) * 100">{{ p.tip }}</span>
    }
    <span class="sr-only" aria-live="polite">{{ liveTip() }}</span>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      margin-top: 6px;
      border-radius: var(--radius-tag);
      outline: none;
    }
    :host(:focus-visible) {
      box-shadow: var(--focus-ring);
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .band {
      fill: color-mix(in srgb, var(--chart-rank-band) 22%, transparent);
    }
    .mean {
      stroke: var(--chart-rank);
      stroke-width: 1;
      stroke-dasharray: 4 3;
    }
    .cursor {
      stroke: var(--color-text-subtle);
      stroke-width: 1;
    }
    .dot {
      fill: var(--color-text-subtle);
      &.is-active {
        fill: var(--color-text);
      }
    }
    .avg {
      fill: none;
      stroke: var(--chart-me);
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }
    .avg-end {
      fill: var(--chart-me);
      stroke: var(--color-surface-sunken);
      stroke-width: 1.5;
    }
    .tip {
      position: absolute;
      bottom: calc(100% + 4px);
      z-index: 2;
      padding: 4px 8px;
      border-radius: var(--radius-control-sm);
      background: var(--color-surface-active);
      border: 1px solid var(--color-line-strong);
      font-size: 12px;
      color: var(--color-text);
      white-space: nowrap;
      transform: translateX(-50%);
      pointer-events: none;
      &--start {
        transform: translateX(-8px);
      }
      &--end {
        transform: translateX(calc(-100% + 8px));
      }
    }
  `,
})
export class StatTrendComponent {
  readonly points = input.required<TrendPoint[]>();
  readonly average = input.required<number[]>();
  readonly band = input<{ lo: number; hi: number } | null>(null);
  readonly mean = input<number | null>(null);
  readonly label = input.required<string>();
  protected readonly active = signal<number | null>(null);
  protected readonly liveTip = computed(() => {
    const i = this.active();
    return i === null ? '' : (this.points()[i]?.tip ?? '');
  });
  protected readonly w = W;
  protected readonly h = H;
  protected readonly Math = Math;

  private readonly scale = computed(() => {
    const b = this.band();
    const m = this.mean();
    return tileScale([...this.points().map((p) => p.value), ...this.average(), ...(b ? [b.lo, b.hi] : []), ...(m !== null ? [m] : [])]);
  });

  protected x(i: number): number {
    const n = this.points().length;
    return n > 1 ? PAD + (i * (W - 2 * PAD)) / (n - 1) : W / 2;
  }

  protected y(v: number): number {
    const { min, max } = this.scale();
    return Math.round((PAD + (1 - (v - min) / (max - min)) * (H - 2 * PAD)) * 100) / 100;
  }

  protected readonly avgLine = computed(() =>
    this.average()
      .map((v, i) => `${this.x(i)},${this.y(v)}`)
      .join(' ')
  );

  protected onMove(e: PointerEvent): void {
    const n = this.points().length;
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    if (!n || !rect.width) return;
    const fx = ((e.clientX - rect.left) / rect.width) * W;
    this.active.set(Math.max(0, Math.min(n - 1, Math.round(((fx - PAD) / (W - 2 * PAD)) * (n - 1)))));
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.points().length;
    if (!n) return;
    const cur = this.active() ?? n - 1;
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    this.active.set(Math.max(0, Math.min(n - 1, next)));
  }
}
