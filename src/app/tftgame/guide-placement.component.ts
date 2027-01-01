import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { COLS, ROWS, cellOf } from '../tft/logic/board';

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

/** Static board of the positioning chapter: roles, not champions, so it stays right from one set to the next. */
@Component({
  selector: 'app-guide-placement',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="board" role="img" [attr.aria-label]="'TFTGUIDE.POSITION.ALT' | translate">
      <p class="board__label">{{ 'TFTDATA.BOARD.FRONT' | translate }}</p>
      <div class="board__rows">
        @for (row of rows; track row) {
          <div class="board__row">
            @for (col of cols; track col) {
              @let role = placement.get(cellOf(row, col));
              <div class="hexcell" [attr.data-role]="role">
                <span class="hexcell__shape"></span>
                <span class="hexcell__inner">{{ role ? ('TFTGUIDE.POSITION.' + role + '_SHORT' | translate) : '' }}</span>
              </div>
            }
          </div>
        }
      </div>
      <p class="board__label">{{ 'TFTDATA.BOARD.BACK' | translate }}</p>
    </div>
    <ul class="legend" aria-hidden="true">
      @for (role of roles; track role) {
        <li [attr.data-role]="role"><b>{{ 'TFTGUIDE.POSITION.' + role + '_SHORT' | translate }}</b>{{ 'TFTGUIDE.POSITION.' + role | translate }}</li>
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
      margin-right: 7px;
      padding: 1px 7px;
      border-radius: 5px;
      border: 1px solid var(--role);
      color: var(--color-text);
    }
  `,
})
export class GuidePlacementComponent {
  protected readonly rows = Array.from({ length: ROWS }, (_, i) => i);
  protected readonly cols = Array.from({ length: COLS }, (_, i) => i);
  protected readonly cellOf = cellOf;
  protected readonly placement = PLACEMENT;
  protected readonly roles: readonly Role[] = ['TANK', 'RANGED', 'CARRY'];
}
