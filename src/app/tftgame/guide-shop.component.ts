import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { costColor } from '../tft/ui/tft-ui.components';
import { GUIDE_IMG, GameIconComponent } from './game-icon.component';
import { TFT_GUIDE } from './tft-guide.data';

/** Shop of the client: buttons, champion cards in the colour of their cost, and what each part is for. */
@Component({
  selector: 'app-guide-shop',
  standalone: true,
  imports: [TranslateModule, GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure>
      <div class="shop" role="img" [attr.aria-label]="'TFTGUIDE.SHOP.ALT' | translate">
        <div class="buttons" aria-hidden="true">
          <span class="button" [style.background-image]="'url(/' + img + 'button-xp.webp)'">{{ 'TFTGUIDE.SHOP.XP' | translate }}<b><app-game-icon name="coins" [size]="16" />4</b></span>
          <span class="button" [style.background-image]="'url(/' + img + 'button-reroll.webp)'">{{ 'TFTGUIDE.SHOP.REROLL' | translate }}<b><app-game-icon name="coins" [size]="16" />2</b></span>
        </div>
        <div class="cards" aria-hidden="true">
          @for (c of cards; track c.art) {
            <span class="card" [style.--cost]="costColor(c.cost)">
              <img [src]="img + 'shop-' + c.art + '.webp'" alt="" width="256" height="152" loading="lazy" />
              <span class="card__bar"><span>{{ c.name }}</span><b><app-game-icon name="coins" [size]="14" />{{ c.cost }}</b></span>
            </span>
          }
        </div>
      </div>
      <figcaption>
        <ul>
          @for (n of notes; track n.key) {
            <li><app-game-icon [name]="n.icon" [size]="18" /><span>{{ 'TFTGUIDE.SHOP.' + n.key | translate }}</span></li>
          }
        </ul>
      </figcaption>
    </figure>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 16px;
    }
    figure {
      margin: 0;
    }
    .shop {
      display: grid;
      grid-template-columns: 148px minmax(0, 1fr);
      gap: 8px;
      padding: 10px;
      border-radius: 10px;
      border: 2px solid var(--tft-trait-unique);
      background: var(--color-night);
    }
    .buttons {
      display: grid;
      gap: 8px;
    }
    .button {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-height: 52px;
      padding: 4px 10px;
      background: center / 100% 100% no-repeat;
      font-size: 14px;
      font-weight: 700;
      line-height: 1.25;
      color: var(--color-text);
    }
    b {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-variant-numeric: tabular-nums;
    }
    .button b {
      color: var(--color-gold);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 6px;
    }
    .card {
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 2px solid var(--cost);
      border-radius: 4px;
    }
    .card img {
      display: block;
      flex: 1;
      width: 100%;
      min-height: 0;
      height: auto;
      aspect-ratio: 256 / 190;
      object-fit: cover;
    }
    .card__bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      padding: 4px 6px;
      background: color-mix(in srgb, var(--cost) 42%, var(--color-night));
      font-size: 13px;
      font-weight: 600;
      line-height: 1.3;
      color: var(--color-text);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 20px;
      margin: 12px 0 0;
      padding: 0;
      list-style: none;
      font-size: 14px;
      line-height: 1.5;
      color: var(--color-text-secondary);
    }
    li {
      display: flex;
      gap: 9px;
    }
    li app-game-icon {
      margin-top: 2px;
      color: var(--color-gold);
    }
    @media (max-width: 767px) {
      .shop {
        grid-template-columns: 1fr;
      }
      .buttons {
        grid-template-columns: 1fr 1fr;
      }
      .cards {
        grid-template-columns: repeat(6, minmax(0, 1fr));
      }
      .card {
        grid-column: span 2;
      }
      .card:nth-child(n + 4) {
        grid-column: span 3;
      }
      .card:nth-child(n + 4) img {
        aspect-ratio: 256 / 120;
      }
      ul {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class GuideShopComponent {
  protected readonly img = GUIDE_IMG;
  protected readonly costColor = costColor;
  protected readonly cards = TFT_GUIDE.shopExample;
  protected readonly notes = [
    { key: 'N_XP', icon: 'xp' },
    { key: 'N_REROLL', icon: 'reroll' },
    { key: 'N_COLOUR', icon: 'champions' },
    { key: 'N_LEVEL', icon: 'star' },
  ];
}
