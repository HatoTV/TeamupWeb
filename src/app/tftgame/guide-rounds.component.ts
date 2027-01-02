import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { GUIDE_IMG, GameIconComponent } from './game-icon.component';
import { RoundKind, TFT_GUIDE } from './tft-guide.data';

/** Rounds shown with a picture of the client; the others use one of its icons. */
const PICTURES: ReadonlySet<RoundKind> = new Set<RoundKind>(['minions', 'krugs', 'wolves', 'raptors', 'dragon', 'elder']);
const TONE: Partial<Record<RoundKind, string>> = { combat: 'tft', augment: 'augment', carousel: 'gold', encounter: 'gold' };

/** Every round of a game, stage by stage, with the icons of the in-game round tracker. */
@Component({
  selector: 'app-guide-rounds',
  standalone: true,
  imports: [TranslateModule, GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table>
      <caption>{{ 'TFTGUIDE.ROUNDS.TITLE' | translate }}</caption>
      <tbody>
        @for (s of stages; track s.stage) {
          <tr>
            <th scope="row"><span class="sr-only">{{ 'TFTGUIDE.ROUNDS.STAGE' | translate }} </span>{{ s.stage }}{{ s.last ? '+' : '' }}</th>
            @for (r of s.rounds; track $index; let i = $index) {
              <td [attr.data-tone]="r.tone">
                <span class="round">
                  @if (r.picture) {
                    <img [src]="img + r.kind + '.webp'" alt="" width="34" height="34" [class.is-small]="r.kind === 'minions'" />
                  } @else {
                    <app-game-icon [name]="r.kind === 'combat' ? 'swords' : r.kind" [size]="22" />
                  }
                </span>
                <span class="number" aria-hidden="true">{{ s.stage }}-{{ i + 1 }}</span>
                <span class="sr-only">{{ s.stage }}-{{ i + 1 }} {{ 'TFTGUIDE.ROUNDS.KIND.' + r.kind | translate }}</span>
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
    <ul class="legend" aria-hidden="true">
      @for (l of legend; track l.kind) {
        <li [attr.data-tone]="l.tone">
          @if (l.picture) {
            <img [src]="img + l.kind + '.webp'" alt="" width="20" height="20" />
          } @else {
            <app-game-icon [name]="l.kind === 'combat' ? 'swords' : l.kind" [size]="18" />
          }
          {{ 'TFTGUIDE.ROUNDS.LEGEND.' + l.kind | translate }}
        </li>
      }
    </ul>
    <p class="note">{{ 'TFTGUIDE.ROUNDS.NOTE' | translate }}</p>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 16px;
      padding: 16px;
      border-radius: 12px;
      background: var(--color-surface);
      border: 1px solid var(--color-line);
    }
    table {
      width: 100%;
      table-layout: fixed;
      border-collapse: separate;
      border-spacing: 0 6px;
    }
    caption {
      font-family: var(--font-display);
      font-stretch: var(--stretch-heading);
      font-weight: 700;
      font-size: 18px;
      line-height: 1.3;
      text-align: left;
      text-transform: uppercase;
      color: var(--color-text);
    }
    th {
      width: 40px;
      font-family: var(--font-numeric);
      font-size: 22px;
      font-weight: 800;
      text-align: left;
      color: var(--color-text);
    }
    td {
      padding: 7px 0 5px;
      background: var(--color-surface-plus);
      text-align: center;
    }
    td:nth-child(2) {
      border-radius: 8px 0 0 8px;
    }
    td:last-child {
      border-radius: 0 8px 8px 0;
    }
    [data-tone='tft'] {
      color: color-mix(in srgb, var(--color-tft) 75%, var(--color-text));
    }
    [data-tone='gold'] {
      color: var(--color-gold);
    }
    [data-tone='augment'] {
      color: var(--tft-cost-4);
    }
    .round {
      display: grid;
      place-items: center;
      height: 34px;
    }
    .round img {
      width: 34px;
      height: 34px;
      border-radius: 6px;
    }
    .round img.is-small {
      width: 28px;
      height: 28px;
    }
    .number {
      display: block;
      margin-top: 2px;
      font-size: 12px;
      line-height: 1.3;
      font-variant-numeric: tabular-nums;
      color: var(--color-text-muted);
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 20px;
      margin: 10px 0 0;
      padding: 0;
      list-style: none;
      font-size: 14px;
    }
    .legend li {
      display: flex;
      align-items: center;
      gap: 7px;
      line-height: 1.4;
    }
    .legend img {
      border-radius: 4px;
    }
    .note {
      margin-top: 10px;
      font-size: 13px;
      line-height: 1.5;
      color: var(--color-text-muted);
    }
    @media (max-width: 767px) {
      :host {
        padding: 14px 10px;
      }
      th {
        width: 30px;
        font-size: 19px;
      }
    }
  `,
})
export class GuideRoundsComponent {
  protected readonly img = GUIDE_IMG;
  protected readonly stages = TFT_GUIDE.rounds.map((rounds, i, all) => ({ stage: i + 1, last: i === all.length - 1, rounds: rounds.map(view) }));
  protected readonly legend = (['combat', 'augment', 'carousel', 'krugs', 'encounter'] as const).map(view);
}

function view(kind: RoundKind) {
  return { kind, picture: PICTURES.has(kind), tone: TONE[kind] ?? 'pve' };
}
