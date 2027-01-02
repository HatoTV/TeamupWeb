import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { BUDGET_STAGES, healthZone, lossesLeft } from './tft-guide.logic';

/** « How many losses do you have left? »: health slider and stage → losses left and what to do with the gold. */
@Component({
  selector: 'app-health-budget',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="title">{{ 'TFTGUIDE.HEALTH.CARD' | translate }}</p>
    <div class="controls">
      <div>
        <label for="guide-health">{{ 'TFTGUIDE.HEALTH.SLIDER' | translate }} <b class="num">{{ health() }}</b></label>
        <input id="guide-health" type="range" min="1" max="100" [value]="health()" (input)="health.set(+$any($event.target).value)" />
      </div>
      <div role="group" aria-labelledby="guide-stage">
        <p class="legend" id="guide-stage">{{ 'TFTGUIDE.HEALTH.STAGE' | translate }}</p>
        <div class="stages">
          @for (s of stages; track s; let last = $last) {
            <button type="button" [attr.aria-pressed]="stage() === s" (click)="stage.set(s)">{{ s }}{{ last ? '+' : '' }}</button>
          }
        </div>
      </div>
    </div>
    <div class="result" [attr.data-zone]="zone()" aria-live="polite" aria-atomic="true">
      <p class="count">
        <span class="count__n num">{{ losses() }}</span>
        <span class="count__label">{{ (losses() > 1 ? 'TFTGUIDE.HEALTH.LOSSES' : 'TFTGUIDE.HEALTH.LOSS') | translate }}</span>
      </p>
      <div>
        <p class="zone">{{ 'TFTGUIDE.ZONES.' + zone() + '.TITLE' | translate }}</p>
        <p class="advice">
          {{ 'TFTGUIDE.ZONES.' + zone() + '.TEXT' | translate }}
          @if (late()) {
            {{ 'TFTGUIDE.ZONES.LATE' | translate }}
          }
        </p>
      </div>
    </div>
    <p class="note">{{ 'TFTGUIDE.HEALTH.NOTE' | translate }}</p>
  `,
  styleUrl: './health-budget.component.scss',
})
export class HealthBudgetComponent {
  protected readonly stages = BUDGET_STAGES;
  protected readonly health = signal(80);
  protected readonly stage = signal(4);
  protected readonly losses = computed(() => lossesLeft(this.health(), this.stage()));
  protected readonly zone = computed(() => healthZone(this.losses()));
  /** Last stages with health to spare: the game is about to end. */
  protected readonly late = computed(() => this.stage() === this.stages[this.stages.length - 1] && this.zone() === 'invest');
}
