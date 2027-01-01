import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { IconComponent } from '../shared/ui/icon/icon.component';

/** YouTube id of « Comment jouer à TFT ? ». Empty: nothing is shown. */
export const GUIDE_VIDEO_ID: string = '';
/** Local thumbnail (16:9): nothing is requested from YouTube before the click. */
const GUIDE_VIDEO_THUMB = 'assets/img/site/bkgContent_Tft.webp';

/** Video of the guide: a local thumbnail, then the youtube-nocookie.com player once the visitor presses play. */
@Component({
  selector: 'app-guide-video',
  standalone: true,
  imports: [TranslateModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (playing()) {
      <iframe
        [src]="url()"
        [title]="'TFTGUIDE.VIDEO.TITLE' | translate"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerpolicy="strict-origin-when-cross-origin"
        allowfullscreen
      ></iframe>
    } @else {
      <button type="button" (click)="playing.set(true)">
        <img [src]="thumb" alt="" width="1600" height="900" loading="lazy" />
        <span class="label"><app-icon name="play" [size]="22" />{{ 'TFTGUIDE.VIDEO.PLAY' | translate }}</span>
        <span class="note">{{ 'TFTGUIDE.VIDEO.NOTE' | translate }}</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      aspect-ratio: 16 / 9;
      overflow: hidden;
      border-radius: var(--radius-card);
      border: 1px solid var(--color-line);
      background: var(--color-surface);
    }
    iframe,
    button,
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
    }
    img {
      object-fit: cover;
      opacity: 0.55;
    }
    button {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 16px;
      background: none;
      color: var(--color-text);
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--color-gold);
      outline-offset: -4px;
    }
    .label {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 10px;
      min-height: var(--touch-target);
      padding: 10px 20px;
      border-radius: var(--radius-control);
      background: var(--color-gold);
      color: var(--color-on-gold);
      font: 700 17px/1.2 var(--font-body);
    }
    .note {
      position: relative;
      font: 500 13px/1.4 var(--font-body);
    }
  `,
})
export class GuideVideoComponent {
  readonly videoId = input.required<string>();
  protected readonly thumb = GUIDE_VIDEO_THUMB;
  protected readonly playing = signal(false);
  private readonly sanitizer = inject(DomSanitizer);
  // The id is a constant of the code, encoded: the trusted URL never holds visitor input.
  protected readonly url = computed(() =>
    this.sanitizer.bypassSecurityTrustResourceUrl(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(this.videoId())}?autoplay=1&rel=0`)
  );
}
