import { BuildDataService, StaticCore } from '../../core/data/build-data.service';
import { Lang } from '../../core/site.config';

const DDRAGON = 'https://ddragon.leagueoflegends.com/cdn';

/** Queue id → translation key (PROFILE.QUEUES.*). */
export const QUEUE_KEYS: Record<number, string> = {
  420: 'SOLO',
  440: 'FLEX',
  450: 'ARAM',
  400: 'DRAFT',
  430: 'BLIND',
  490: 'QUICKPLAY',
  480: 'SWIFTPLAY',
  1700: 'ARENA',
  1710: 'ARENA',
  900: 'URF',
  1900: 'URF',
  1300: 'NEXUS_BLITZ',
  2400: 'MAYHEM',
  720: 'ARAM_CLASH',
  700: 'CLASH',
  0: 'CUSTOM',
};

export function queueKey(queue: number | null | undefined): string {
  return `PROFILE.QUEUES.${QUEUE_KEYS[queue ?? -1] ?? 'OTHER'}`;
}

/** Icons and number formats of the profile (Data Dragon assets of the latest published patch). */
export class ProfileUi {
  constructor(
    private readonly builds: BuildDataService,
    private readonly core: () => StaticCore | null,
    private readonly version: () => string | null,
    private readonly lang: () => Lang
  ) {}

  championName(id: number): string {
    return this.core()?.champions[id]?.name ?? '';
  }

  /** Data Dragon id of a champion (« MonkeyKing »), null before the static data. */
  championKey(id: number): string | null {
    return this.core()?.champions[id]?.id ?? null;
  }

  championIcon(id: number): string {
    const c = this.core()?.champions[id];
    const v = this.version();
    return c && v ? this.builds.championIcon(v, c.id) : '';
  }

  itemIcon(id: number): string {
    const v = this.version();
    return id && v ? this.builds.itemIcon(v, id) : '';
  }

  itemName(id: number): string {
    return this.core()?.items[id]?.name ?? '';
  }

  spellIcon(id: number): string {
    const s = this.core()?.summoners[id];
    const v = this.version();
    return s && v ? this.builds.spellIcon(v, s.icon) : '';
  }

  spellName(id: number): string {
    return this.core()?.summoners[id]?.name ?? '';
  }

  /** Rune (perk) or rune tree (style) icon and name. */
  rune(id: number): { icon: string; name: string } | null {
    for (const tree of this.core()?.runeTrees ?? []) {
      if (tree.id === id) return { icon: this.builds.runeIcon(tree.icon), name: tree.name };
      for (const slot of tree.slots) {
        const r = slot.find((x) => x.id === id);
        if (r) return { icon: this.builds.runeIcon(r.icon), name: r.name };
      }
    }
    return null;
  }

  profileIcon(id: number): string {
    const v = this.version();
    return v ? `${DDRAGON}/${v}/img/profileicon/${id}.png` : '';
  }

  emblem(tier: string | null | undefined): string {
    return `assets/img/ranks/${(tier ?? 'iron').toLowerCase()}.webp`;
  }

  private locale(): string {
    return this.lang() === 'fr' ? 'fr-FR' : 'en-US';
  }

  num(n: number, digits = 1): string {
    return n.toLocaleString(this.locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  int(n: number): string {
    return Math.round(n).toLocaleString(this.locale());
  }

  /** 12 345 → « 12,3k ». */
  short(n: number): string {
    return n >= 1000 ? `${this.num(n / 1000, 1)}k` : this.int(n);
  }

  pct(rate: number, digits = 0): string {
    return `${this.num(rate * 100, digits)} %`.replace(' %', this.lang() === 'fr' ? ' %' : '%');
  }

  kda(ratio: number): string {
    return `${this.num(ratio, 2)}:1`;
  }

  duration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** « il y a 3 h » / « 3 h ago ». */
  ago(ms: number, now = Date.now()): string {
    const rtf = new Intl.RelativeTimeFormat(this.locale(), { numeric: 'auto' });
    const diff = (ms - now) / 1000;
    const abs = Math.abs(diff);
    if (abs < 60) return rtf.format(Math.round(diff), 'second');
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    if (abs < 30 * 86400) return rtf.format(Math.round(diff / 86400), 'day');
    return rtf.format(Math.round(diff / (30 * 86400)), 'month');
  }

  /** « 12 nov. » / « Nov 12 ». */
  date(ms: number): string {
    return new Date(ms).toLocaleDateString(this.locale(), { day: 'numeric', month: 'short' });
  }

  /** Percentile as an ordinal: « 88e », « 1er » / « 88th », « 1st ». */
  ordinal(n: number): string {
    const v = Math.round(n);
    if (this.lang() === 'fr') return v === 1 ? '1er' : `${v}e`;
    const tens = v % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[v % 10] ?? 'th';
    return `${v}${suffix}`;
  }

  /** Signed delta: « +5,4 » / « −1:12 ». */
  signed(n: number, digits = 1): string {
    const sign = n > 0 ? '+' : n < 0 ? '−' : '±';
    return `${sign}${this.num(Math.abs(n), digits)}`;
  }

  signedDuration(seconds: number): string {
    const sign = seconds > 0 ? '+' : seconds < 0 ? '−' : '±';
    return `${sign}${this.duration(Math.abs(seconds))}`;
  }

  /** KDA ratio colour class (same scale as the site's win badges). */
  kdaClass(ratio: number): string {
    return ratio >= 5 ? 'is-great' : ratio >= 3 ? 'is-good' : ratio >= 2 ? 'is-fair' : 'is-low';
  }
}
