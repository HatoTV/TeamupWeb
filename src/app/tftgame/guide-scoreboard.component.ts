import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { GUIDE_IMG, GameIconComponent } from './game-icon.component';

/**
 * Player list as in the client: pictures of the in-game tutorial, with the crossed swords where the client puts them
 * (under the health points of a possible next opponent).
 */
@Component({
  selector: 'app-guide-scoreboard',
  standalone: true,
  imports: [TranslateModule, GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure>
      <div class="scene" role="img" [attr.aria-label]="'TFTGUIDE.SCOREBOARD.ALT' | translate">
        <img class="scene__bg" [src]="img + 'shot-scouting.webp'" alt="" width="1104" height="624" loading="lazy" />
        <div class="list" aria-hidden="true">
          @for (p of players; track p.n) {
            <div class="row" [class.row--self]="p.n === 1">
              @if (p.label) {
                <span class="row__label" [class.is-possible]="p.possible">{{ 'TFTGUIDE.SCOREBOARD.' + p.label | translate }}</span>
              }
              <span class="player">
                <img [src]="img + 'player-' + p.n + '.webp'" alt="" width="290" [attr.height]="p.height" loading="lazy" />
                @if (p.possible) {
                  <span class="player__state"><app-game-icon name="swords" [size]="24" /></span>
                }
              </span>
            </div>
          }
        </div>
      </div>
      <figcaption>{{ 'TFTGUIDE.SCOREBOARD.CAPTION' | translate }}</figcaption>
    </figure>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 20px;
    }
    figure {
      margin: 0;
    }
    .scene {
      position: relative;
      display: flex;
      justify-content: flex-end;
      overflow: hidden;
      padding: 14px 10px 14px 0;
      border-radius: 12px;
      border: 1px solid var(--color-line);
      background: var(--color-night);
    }
    .scene__bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: 0 50%;
    }
    .scene::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, transparent 20%, color-mix(in srgb, var(--color-night) 82%, transparent) 70%);
    }
    .list {
      position: relative;
      z-index: 1;
      display: grid;
      gap: 4px;
      justify-items: end;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .row__label {
      padding: 3px 9px;
      border-radius: 6px;
      background: var(--color-night);
      font-size: 13px;
      font-weight: 600;
      line-height: 1.4;
      color: var(--color-text-secondary);
    }
    .row__label.is-possible {
      background: var(--color-gold);
      color: var(--color-night);
    }
    .player {
      position: relative;
      display: block;
      width: 290px;
    }
    .player img {
      display: block;
      width: 100%;
      height: auto;
    }
    .player__state {
      position: absolute;
      top: 66%;
      left: 35%;
      display: grid;
      place-items: center;
      width: 24%;
      height: 34%;
      background: var(--color-night);
      clip-path: polygon(0 0, 80% 0, 100% 100%, 20% 100%);
      color: var(--color-gold);
    }
    figcaption {
      margin-top: 8px;
      font-size: 13px;
      line-height: 1.5;
      color: var(--color-text-muted);
    }
    @media (max-width: 767px) {
      .player {
        width: 220px;
      }
      .player__state app-game-icon {
        scale: 0.8;
      }
      .row__label {
        font-size: 12px;
      }
    }
  `,
})
export class GuideScoreboardComponent {
  protected readonly img = GUIDE_IMG;
  protected readonly players = [
    { n: 1, height: 130, possible: false, label: 'YOU' },
    { n: 3, height: 98, possible: true, label: 'POSSIBLE' },
    { n: 4, height: 98, possible: false, label: 'NOT' },
    { n: 2, height: 100, possible: true, label: 'POSSIBLE' },
    { n: 5, height: 98, possible: false, label: 'NOT' },
  ];
}
