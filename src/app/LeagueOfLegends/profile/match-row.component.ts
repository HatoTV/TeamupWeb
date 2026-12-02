import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { RouteContextService } from '../../core/route-context.service';
import { riotIdSlug } from '../../core/riot/riot-id';
import { ProfileError, LolProfileApi } from './profile-api.service';
import {
  TimelineLike,
  badgesOf,
  buildOrder,
  goldCurve,
  kdaRatio,
  killParticipation,
  participantIdOf,
  skillOrder,
} from './profile-metrics';
import { LolMatch, LolPlayer } from './profile-types';
import { ProfileUi, queueKey } from './profile-ui';

type DetailTab = 'score' | 'build' | 'gold';
const SKILL_KEYS = ['', 'Q', 'W', 'E', 'R'];

/** One game of the history: summary line (button with aria-expanded) and, when expanded, its three tabs. */
@Component({
  selector: 'app-match-row',
  standalone: true,
  imports: [TranslateModule, RouterLink],
  templateUrl: './match-row.component.html',
  styleUrl: './match-row.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchRowComponent {
  readonly match = input.required<LolMatch>();
  readonly puuid = input.required<string>();
  readonly region = input.required<string>();
  readonly ui = input.required<ProfileUi>();
  readonly expanded = input(false);
  readonly now = input(Date.now());
  readonly toggle = output<void>();

  protected readonly ctx = inject(RouteContextService);
  private readonly api = inject(LolProfileApi);
  protected readonly skillKeys = SKILL_KEYS;
  protected readonly queueKey = queueKey;
  protected readonly kdaRatio = kdaRatio;

  protected readonly tab = signal<DetailTab>('score');
  protected readonly timeline = signal<TimelineLike | null>(null);
  protected readonly timelineState = signal<'idle' | 'loading' | 'error'>('idle');

  protected readonly me = computed(() => this.match().players.find((p) => p.puuid === this.puuid())!);
  protected readonly result = computed(() => (this.match().remake ? 'remake' : this.me().win ? 'win' : 'loss'));
  protected readonly badges = computed(() => badgesOf(this.match(), this.me()));
  protected readonly kp = computed(() => killParticipation(this.match(), this.me()));
  protected readonly minutes = computed(() => Math.max(this.match().duration / 60, 1));
  protected readonly teams = computed(() => {
    const m = this.match();
    const order = [this.me().team, ...[100, 200].filter((t) => t !== this.me().team)];
    return order.map((id) => {
      const players = m.players.filter((p) => p.team === id);
      return { id, info: m.teams.find((t) => t.id === id), players, win: players[0]?.win ?? false };
    });
  });
  protected readonly maxDamage = computed(() => Math.max(1, ...this.match().players.map((p) => p.dmg)));

  protected readonly build = computed(() => {
    const t = this.timeline();
    const pid = t ? participantIdOf(t, this.puuid()) : null;
    return t && pid ? { order: buildOrder(t, pid), skills: skillOrder(t, pid) } : null;
  });
  protected readonly gold = computed(() => {
    const t = this.timeline();
    if (!t) return null;
    const raw = goldCurve(t);
    // Own team positive.
    const values = this.me().team === 100 ? raw : raw.map((v) => -v);
    const max = Math.max(1000, ...values.map((v) => Math.abs(v)));
    const w = 600;
    const h = 160;
    const step = values.length > 1 ? w / (values.length - 1) : w;
    const pts = values.map((v, i) => [Math.round(i * step * 10) / 10, Math.round((h / 2 - (v / max) * (h / 2 - 8)) * 10) / 10]);
    return { values, max, w, h, line: pts.map((p) => p.join(',')).join(' '), area: `0,${h / 2} ${pts.map((p) => p.join(',')).join(' ')} ${w},${h / 2}`, final: values[values.length - 1] ?? 0 };
  });

  protected onToggle(): void {
    this.toggle.emit();
  }

  protected async selectTab(tab: DetailTab): Promise<void> {
    this.tab.set(tab);
    if (tab !== 'score' && !this.timeline() && this.timelineState() !== 'loading') {
      this.timelineState.set('loading');
      try {
        this.timeline.set((await this.api.timeline(this.region(), this.match().id)) as TimelineLike);
        this.timelineState.set('idle');
      } catch (e) {
        this.timelineState.set(e instanceof ProfileError ? 'error' : 'error');
      }
    }
  }

  protected link(p: LolPlayer): string | null {
    return p.name && p.tag ? this.ctx.link(`/lol/profil/${this.region()}/${encodeURIComponent(riotIdSlug({ gameName: p.name, tagLine: p.tag }))}`) : null;
  }

  protected teamTotal(players: LolPlayer[], key: 'k'): number {
    return players.reduce((s, p) => s + p[key], 0);
  }

  protected keystone(p: LolPlayer): number {
    return p.runes.perks[0] ?? 0;
  }
}
