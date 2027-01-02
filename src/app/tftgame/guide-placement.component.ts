import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { COLS, ROWS, cellOf } from '../tft/logic/board';
import { TftChampion } from '../tft/logic/tft-types';
import { GameIconComponent } from './game-icon.component';

type Role = 'TANK' | 'RANGED' | 'CARRY';

/** Example placement: tanks in front, ranged champions behind, the carry in a back corner. */
const PLACEMENT = new Map<number, Role>([
  [cellOf(0, 3), 'TANK'],
  [cellOf(0, 4), 'TANK'],
  [cellOf(0, 5), 'TANK'],
  [cellOf(3, 3), 'RANGED'],
  [cellOf(3, 4), 'RANGED'],
  [cellOf(3, 6), 'CARRY'],
]);

/** Static board of the positioning chapter: example champions of the guide's set, or the roles alone without them. */
@Component({
  selector: 'app-guide-placement',
  standalone: true,
  imports: [TranslateModule, GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="board" role="img" [attr.aria-label]="'TFTGUIDE.POSITION.ALT' | translate">
      <p class="board__label">{{ 'TFTDATA.BOARD.FRONT' | translate }}</p>
      <div class="board__rows">
        @for (row of rows; track row) {
          <div class="board__row">
            @for (col of cols; track col) {
              @let role = placement.get(cellOf(row, col));
              @let icon = role ? units()[places.indexOf(cellOf(row, col))]?.icon : null;
              <div class="hexcell" [attr.data-role]="role">
                <span class="hexcell__shape"></span>
                <span class="hexcell__inner">
                  @if (icon) {
                    <img [src]="icon" alt="" width="64" height="64" loading="lazy" />
                  } @else if (role) {
                    {{ 'TFTGUIDE.POSITION.' + role + '_SHORT' | translate }}
                  }
                </span>
                @if (role) {
                  <span class="badge"><app-game-icon [name]="icons[role]" [size]="14" /></span>
                }
              </div>
            }
          </div>
        }
      </div>
      <p class="board__label">{{ 'TFTDATA.BOARD.BACK' | translate }}</p>
    </div>
    <ul class="legend" aria-hidden="true">
      @for (role of roles; track role) {
        <li [attr.data-role]="role"><b><app-game-icon [name]="icons[role]" [size]="14" /></b>{{ 'TFTGUIDE.POSITION.' + role | translate }}</li>
      }
    </ul>
  `,
  styleUrl: '../tft/ui/_tft-board.scss',
  styles: `
    :host {
      --board-max: 460px;
      display: block;
      margin-top: 16px;
      padding: 12px 16px 16px;
      border-radius: 12px;
      background: var(--color-surface);
      border: 1px solid var(--color-line);
    }
    [data-role='TANK'] {
      --role: var(--tft-cost-3);
    }
    [data-role='RANGED'] {
      --role: var(--tft-cost-1);
    }
    [data-role='CARRY'] {
      --role: var(--color-gold);
    }
    .hexcell[data-role] {
      --hex-border: var(--role);
    }
    .hexcell[data-role] .hexcell__inner {
      inset: 3px;
    }
    .badge {
      position: absolute;
      bottom: -2px;
      left: 50%;
      z-index: 2;
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      transform: translateX(-50%);
      background: var(--color-night);
      border: 2px solid var(--role);
      color: var(--color-text);
    }
    .hexcell__inner {
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: clamp(14px, calc(var(--w) * 0.36), 22px);
      line-height: 1;
      color: var(--color-text);
    }
    .hexcell[data-role] .hexcell__inner {
      background: color-mix(in srgb, var(--role) 32%, var(--color-surface-plus));
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px 20px;
      margin: 10px 0 0;
      padding: 0;
      list-style: none;
      font-size: 14px;
      color: var(--color-text-secondary);
    }
    .legend b {
      display: inline-grid;
      margin-right: 7px;
      padding: 3px 5px;
      vertical-align: -3px;
      border-radius: 5px;
      border: 1px solid var(--role);
      color: var(--color-text);
    }
  `,
})
export class GuidePlacementComponent {
  /** Champions in the order of the places: tanks, ranged champions, carry. */
  readonly units = input<readonly (TftChampion | undefined)[]>([]);
  protected readonly places = [...PLACEMENT.keys()];
  protected readonly icons: Record<Role, string> = { TANK: 'armor', RANGED: 'range', CARRY: 'star' };
  protected readonly rows = Array.from({ length: ROWS }, (_, i) => i);
  protected readonly cols = Array.from({ length: COLS }, (_, i) => i);
  protected readonly cellOf = cellOf;
  protected readonly placement = PLACEMENT;
  protected readonly roles: readonly Role[] = ['TANK', 'RANGED', 'CARRY'];
}
