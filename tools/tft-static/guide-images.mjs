#!/usr/bin/env node
// Images of the TFT guide, taken from the files of the current TFT client (CommunityDragon):
//   public/assets/img/tft/guide/{name}.webp
// Usage: node tools/tft-static/guide-images.mjs   (npm run tft:guide-images)
// Run by hand when the client's interface changes or when the example champions change with a new set.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import sharp from 'sharp';

const SOURCE = 'https://explore.communitydragon.org/tft/latest/tft/plugins/gamefeatures/';
const OUT = fileURLToPath(new URL('../../public/assets/img/tft/guide/', import.meta.url));
const icons = 'ui_shared/content/textures/icons/t_icon_';
const rounds = 'set_shared/content/rounds/icons/';
const npe = 'ui_npe/content/textures/';
const unlock = `${npe}unlockcontent/`;
const shop = 'ui_shop/content/textures/';

/** [output name, source path without extension, maximum width] */
const IMAGES = [
  // White shapes, tinted in CSS (app-game-icon).
  ...Object.entries({ swords: 'swords', augment: 'augmentcard', carousel: 'carousel', xp: 'xp', reroll: 'reroll', coins: 'coins', health: 'health', eye: 'eye', champions: 'champs', traits: 'traits', items: 'chestitem', star: 'star', time: 'time', unlocked: 'unlocked', range: 'range', armor: 'armor', fire: 'fire' }).map(([name, file]) => [`i-${name}`, icons + file, 64]),
  ['i-encounter', 'ui_rounds/content/textures/t_encounter_icon', 64],
  ['i-crown', 'ui_shared/content/textures/icons/t_crown_icon', 64],
  ['i-sack', `${shop}t_icon_sack`, 64],
  // Rounds and monsters.
  ['minions', `${rounds}minions/minionscurrent`, 32],
  ['krugs', `${rounds}minions/t_krug_square`, 128],
  ['wolves', `${rounds}minions/t_wolves_square`, 128],
  ['raptors', `${rounds}minions/t_raptor_square`, 128],
  ['dragon', `${rounds}minions/t_dragonair_square`, 128],
  ['elder', `${rounds}minions/t_elderdragon_square`, 128],
  // Buttons, badges and pills.
  ['button-xp', `${unlock}buyexp/t_npe_unlock_buyexp_buttonpc_backplate`, 320],
  ['button-reroll', 'ui_armory_evergreen/content/armorypack/pc/commonstyles/t_button_refreshdefault_pc', 256],
  ['streak-win', `${shop}t_streak_win`, 114],
  ['streak-loss', `${shop}t_streak_loss`, 114],
  ['gold-50', `${unlock}interestgold/t_npe_unlock_interestgold_currencyicon`, 192],
  ['interest', `${unlock}interestgold/t_npe_unlock_interestgold_interesticon`, 192],
  ['unlock', `${shop}t_unlockicon`, 96],
  ['augment-1', `${unlock}augments/t_npe_unlock_augments_icon_t1`, 160],
  ['augment-2', `${unlock}augments/t_npe_unlock_augments_icon_t2`, 160],
  ['augment-3', `${unlock}augments/t_npe_unlock_augments_icon_t3`, 160],
  // Pictures of the in-game tutorial.
  ['stars-2', `${npe}modals/t_npe_ig_modalcontent_2star`, 702],
  ['stars-3', `${npe}modals/t_npe_ig_modalcontent_3star`, 702],
  ['shot-carousel', `${unlock}t_npe_unlock_carousel`, 1104],
  ['shot-items', `${unlock}t_npe_unlock_equipitems`, 1104],
  ['shot-level', `${unlock}buyexp/t_npe_unlock_buyexp_bg`, 1104],
  ['shot-scouting', `${unlock}scouting/t_npe_unlock_scoutingbg`, 1104],
  ...[1, 2, 3, 4, 5].map((n) => [`player-${n}`, `${unlock}scouting/scoreboardpc/t_npe_unlock_scouting_player${n}_pc`, 290]),
  // Shop pictures of the example champions (Set 19).
  ...['elise', 'annie', 'ekko', 'garen', 'ahri', 'missfortune', 'baronnashor'].map((c) => [`shop-${c}`, `set_19/content/champions/${c}/ui/t_19_${c}_pc`, 256]),
  ['shop-lux', 'set_19/content/champions/lux/ui/t_set19_ionic_spark_lux_pc_256x152__1_', 256],
];

mkdirSync(OUT, { recursive: true });
const failed = [];
await Promise.all(
  IMAGES.map(async ([name, path, width]) => {
    const res = await fetch(`${SOURCE}${path}.png`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return void failed.push(`${name}: ${path}`);
    await sharp(Buffer.from(await res.arrayBuffer())).resize({ width, withoutEnlargement: true }).webp({ quality: 80, alphaQuality: 90 }).toFile(join(OUT, `${name}.webp`));
  })
);
console.log(`Guide images: ${IMAGES.length - failed.length}/${IMAGES.length}`);
if (failed.length) {
  console.error(`Not found:\n${failed.join('\n')}`);
  process.exit(1);
}
