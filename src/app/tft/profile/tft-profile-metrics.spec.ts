import { TftCatalog } from '../tft-data.service';
import type { TftStatic } from '../logic/tft-types';
import {
  TftGame,
  TftGamePlayer,
  carryOf,
  costSimilarity,
  mainTraitOf,
  placeTone,
  playStyle,
  playedComps,
  shownPlace,
  summarizeTft,
  tftTags,
  traitUsage,
} from './tft-profile-metrics';

const DATA = {
  set: 18,
  mutator: 'TFTSet18',
  version: '16.23.1',
  generatedAt: '',
  champions: [
    { id: 'A', short: 'a', slug: 'a', name: 'Ashe', cost: 4, traits: ['Ranger', 'Frost'], icon: null, ability: { name: '', desc: '', hasValues: false }, stats: { range: 4 } },
    { id: 'B', short: 'b', slug: 'b', name: 'Braum', cost: 2, traits: ['Guard', 'Frost'], icon: null, ability: { name: '', desc: '', hasValues: false }, stats: { range: 1 } },
    { id: 'C', short: 'c', slug: 'c', name: 'Cait', cost: 1, traits: ['Ranger'], icon: null, ability: { name: '', desc: '', hasValues: false }, stats: { range: 4 } },
    { id: 'D', short: 'd', slug: 'd', name: 'Darius', cost: 1, traits: ['Guard'], icon: null, ability: { name: '', desc: '', hasValues: false }, stats: { range: 1 } },
  ],
  traits: [
    { id: 'Ranger', name: 'Ranger', icon: null, breakpoints: [{ min: 2, style: 'bronze' }, { min: 4, style: 'gold' }] },
    { id: 'Frost', name: 'Frost', icon: null, breakpoints: [{ min: 2, style: 'bronze' }, { min: 3, style: 'silver' }] },
    { id: 'Guard', name: 'Guard', icon: null, breakpoints: [{ min: 2, style: 'silver' }, { min: 4, style: 'gold' }] },
  ],
  items: [
    { id: 'DA_Component_BFSword', short: 's', slug: 's', name: 'Sword', kind: 'component', icon: null },
    { id: 'DA_Component_ChainVest', short: 'v', slug: 'v', name: 'Vest', kind: 'component', icon: null },
    { id: 'DA_Component_NeedlesslyLargeRod', short: 'r', slug: 'r', name: 'Rod', kind: 'component', icon: null },
    { id: 'IE', short: 'ie', slug: 'ie', name: 'Edge', kind: 'complete', icon: null, recipe: ['DA_Component_BFSword', 'DA_Component_BFSword'] },
    { id: 'BT', short: 'bt', slug: 'bt', name: 'Bramble', kind: 'complete', icon: null, recipe: ['DA_Component_ChainVest', 'DA_Component_ChainVest'] },
    { id: 'RB', short: 'rb', slug: 'rb', name: 'Rabadon', kind: 'complete', icon: null, recipe: ['DA_Component_NeedlesslyLargeRod', 'DA_Component_NeedlesslyLargeRod'] },
  ],
} as unknown as TftStatic;
const catalog = new TftCatalog(DATA);

const me = (over: Partial<TftGamePlayer>): TftGamePlayer => ({
  puuid: 'me',
  name: 'Me',
  tag: 'EUW',
  placement: 1,
  level: 8,
  lastRound: 30,
  partner: null,
  augments: [],
  traits: [],
  units: [],
  ...over,
});
const game = (id: string, p: TftGamePlayer, queue = 1100): TftGame => ({ id, queue, start: 0, duration: 2000, patch: '16.23', set: 18, players: [p] });

const rangers = (placement: number, level = 8) =>
  me({ placement, level, traits: [['Ranger', 4, 3], ['Frost', 2, 1]], units: [['A', 2, ['IE', 'IE', 'IE']], ['C', 3, []], ['B', 2, ['BT']]] });
const guards = (placement: number) => me({ placement, traits: [['Guard', 4, 3]], units: [['D', 2, ['RB', 'RB']], ['B', 2, []]] });

describe('TFT profile: places and summary', () => {
  it('Double Up shows the team place; colours follow the convention', () => {
    const du = game('X', me({ placement: 3 }), 1160);
    expect(shownPlace(du, du.players[0]!)).toBe(2);
    expect(placeTone(game('1', me({ placement: 1 })), me({ placement: 1 }))).toBe('first');
    expect(placeTone(game('1', me({ placement: 4 })), me({ placement: 4 }))).toBe('top');
    expect(placeTone(game('1', me({ placement: 6 })), me({ placement: 6 }))).toBe('mid');
    expect(placeTone(game('1', me({ placement: 8 })), me({ placement: 8 }))).toBe('last');
  });

  it('summary: average place, top 4, wins, level, histogram', () => {
    const s = summarizeTft([game('1', rangers(1, 9)), game('2', rangers(4, 8)), game('3', guards(8))], 'me');
    expect(s.games).toBe(3);
    expect(s.avgPlace).toBeCloseTo(13 / 3);
    expect(s.top4).toBeCloseTo(2 / 3);
    expect(s.wins).toBeCloseTo(1 / 3);
    expect(s.histogram).toEqual([1, 0, 0, 1, 0, 0, 0, 1]);
  });
});

describe('TFT profile: boards and comps', () => {
  it('main trait (best style, then units) and main carry (most completed items)', () => {
    expect(mainTraitOf(rangers(1), catalog)).toBe('Ranger');
    expect(carryOf(rangers(1), catalog)).toBe('A');
    expect(carryOf(me({ units: [['C', 3, []]] }), catalog)).toBeNull();
  });

  it('cost-weighted similarity', () => {
    const cost = (id: string) => catalog.champion(id)?.cost ?? 1;
    expect(costSimilarity(new Set(['A', 'B']), new Set(['A', 'B']), cost)).toBe(1);
    expect(costSimilarity(new Set(['A', 'C']), new Set(['A', 'D']), cost)).toBeCloseTo(4 / 6);
  });

  it('groups the games by comp (published comp, else main trait + carry)', () => {
    const games = [game('1', rangers(1)), game('2', rangers(3)), game('3', guards(7))];
    const groups = playedComps(games, 'me', catalog, []);
    expect(groups.length).toBe(2);
    expect(groups[0]).toEqual(jasmine.objectContaining({ key: 'Ranger|A', games: 2, avgPlace: 2 }));
    const published = [{ id: 'ranger-ashe', trait: 'Ranger', carry: 'A', units: [{ id: 'A', stars: 2 }, { id: 'C', stars: 3 }, { id: 'B', stars: 2 }] }] as never;
    expect(playedComps(games, 'me', catalog, published)[0]!.comp).toBeTruthy();
  });
});

describe('TFT profile: play style sliders', () => {
  it('one comp forced → 100; two comps evenly → flexible (0)', () => {
    expect(playStyle([game('1', rangers(1)), game('2', rangers(2))], 'me', catalog)!.force).toBeCloseTo(100);
    expect(playStyle([game('1', rangers(1)), game('2', guards(2))], 'me', catalog)!.force).toBeCloseTo(0);
    expect(playStyle([game('1', rangers(1))], 'me', catalog)).toBeNull();
  });

  it('frontline ↔ damage and physical ↔ magical from the components held', () => {
    // rangers: IE ×3 (6 swords) + Bramble (2 vests) → 2 defensive of 8; physical only.
    const s = playStyle([game('1', rangers(1)), game('2', rangers(2))], 'me', catalog)!;
    expect(s.damage).toBeCloseTo(75);
    expect(s.magic).toBeCloseTo(0);
    // guards: Rabadon ×2 (4 rods) → all magical.
    expect(playStyle([game('1', guards(1)), game('2', guards(2))], 'me', catalog)!.magic).toBeCloseTo(100);
  });
});

describe('TFT profile: favourites and tags', () => {
  it('active traits by games', () => {
    const t = traitUsage([game('1', rangers(1)), game('2', guards(5))], 'me');
    expect(t.map((x) => x.id)).toEqual(['Frost', 'Ranger', 'Guard']); // same games: best average first
  });

  it('tags: forcer, specialist, top 4 streak, fast 8', () => {
    const games = [rangers(2), rangers(1), rangers(3), rangers(6), rangers(2)].map((p, i) => game(String(i), p));
    const tags = tftTags(games, 'me', catalog);
    expect(tags).toContain({ kind: 'forcer' });
    expect(tags).toContain({ kind: 'specialist', trait: 'Ranger' });
    expect(tags).toContain({ kind: 'top4-streak', count: 3 });
    expect(tags).toContain({ kind: 'level', style: 'fast8' });
    expect(tftTags(games.slice(0, 4), 'me', catalog)).toEqual([]); // under 5 games
  });
});
