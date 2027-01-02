import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Folder of the pictures taken from the TFT client (tools/tft-static/guide-images.mjs). */
export const GUIDE_IMG = 'assets/img/tft/guide/';

/** White icon of the TFT client, drawn in the current text colour (decorative). */
@Component({
  selector: 'app-game-icon',
  standalone: true,
  template: '',
  styles: `
    :host {
      display: inline-block;
      flex: none;
      width: var(--size);
      height: var(--size);
      background: currentColor;
      -webkit-mask: var(--icon) center / contain no-repeat;
      mask: var(--icon) center / contain no-repeat;
    }
  `,
  host: { 'aria-hidden': 'true', '[style.--size.px]': 'size()', '[style.--icon]': 'url()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameIconComponent {
  readonly name = input.required<string>();
  readonly size = input(20);
  /** Absolute address: a relative one would be resolved from the style sheet. */
  protected readonly url = computed(() => `url("/${GUIDE_IMG}i-${this.name()}.webp")`);
}
