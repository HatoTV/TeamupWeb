import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Win rate ring (SVG): `value` 0–1, label in the middle. Colours: site tokens. */
@Component({
  selector: 'app-win-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'label()' },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 100 100" aria-hidden="true">
      <circle class="track" cx="50" cy="50" r="42" />
      <circle class="arc" [class.arc--low]="value() < 0.5" cx="50" cy="50" r="42" [attr.stroke-dasharray]="dash()" transform="rotate(-90 50 50)" />
    </svg>
    <span class="text">{{ text() }}</span>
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
      stroke-width: 9;
    }
    .track {
      stroke: var(--diff-5-bg);
    }
    .arc {
      stroke: var(--diff-2);
      stroke-linecap: round;
      transition: stroke-dasharray var(--duration-card) var(--ease-out);
    }
    .arc--low {
      stroke: var(--diff-4);
    }
    .text {
      position: absolute;
      font: 800 var(--win-ring-font, 18px) var(--font-numeric);
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class WinRingComponent {
  readonly value = input.required<number>();
  readonly text = input.required<string>();
  readonly label = input.required<string>();
  readonly size = input(72);
  protected readonly dash = computed(() => {
    const c = 2 * Math.PI * 42;
    return `${Math.max(0, Math.min(1, this.value())) * c} ${c}`;
  });
}

export interface RadarPoint {
  label: string;
  /** 0–100 */
  value: number;
}

/** Radar of the gameplay scores (percentiles): the player's polygon and the tier median (50) in dashes. */
@Component({
  selector: 'app-radar-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'label()' },
  template: `
    <svg viewBox="-165 -150 330 300" aria-hidden="true">
      @for (ring of rings; track ring) {
        <polygon class="grid" [attr.points]="polygon(ring)" />
      }
      @for (p of points(); track p.label; let i = $index) {
        <line class="axis" x1="0" y1="0" [attr.x2]="x(i, 100)" [attr.y2]="y(i, 100)" />
      }
      <polygon class="median" [attr.points]="polygon(50)" />
      <polygon class="player" [attr.points]="playerPolygon()" />
      @for (p of points(); track p.label; let i = $index) {
        <circle class="dot" r="3" [attr.cx]="x(i, p.value)" [attr.cy]="y(i, p.value)" />
        <text class="name" [attr.x]="x(i, 128)" [attr.y]="y(i, 128) - 4" text-anchor="middle">{{ p.label }}</text>
        <text class="value" [attr.x]="x(i, 128)" [attr.y]="y(i, 128) + 10" text-anchor="middle">{{ round(p.value) }}</text>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .grid {
      fill: none;
      stroke: var(--color-line);
    }
    .axis {
      stroke: var(--color-line);
    }
    .median {
      fill: none;
      stroke: var(--color-text-subtle);
      stroke-dasharray: 4 4;
    }
    .player {
      fill: color-mix(in srgb, var(--game-accent) 28%, transparent);
      stroke: var(--game-accent);
      stroke-width: 2;
    }
    .dot {
      fill: var(--game-accent);
    }
    .name {
      font: 600 11px var(--font-body);
      fill: var(--color-text-secondary);
    }
    .value {
      font: 700 11px var(--font-numeric);
      fill: var(--game-accent);
    }
  `,
})
export class RadarChartComponent {
  readonly points = input.required<RadarPoint[]>();
  readonly label = input.required<string>();
  protected readonly rings = [25, 50, 75, 100];
  protected readonly round = Math.round;

  private angle(i: number): number {
    return -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, this.points().length);
  }

  protected x(i: number, v: number): number {
    return Math.round(Math.cos(this.angle(i)) * v * 100) / 100;
  }

  protected y(i: number, v: number): number {
    return Math.round(Math.sin(this.angle(i)) * v * 100) / 100;
  }

  protected polygon(v: number): string {
    return this.points()
      .map((_, i) => `${this.x(i, v)},${this.y(i, v)}`)
      .join(' ');
  }

  protected readonly playerPolygon = computed(() =>
    this.points()
      .map((p, i) => `${this.x(i, p.value)},${this.y(i, p.value)}`)
      .join(' ')
  );
}
