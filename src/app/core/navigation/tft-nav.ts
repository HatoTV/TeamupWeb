import type { LolGuideGroup, LolTool } from './lol-nav';
import { PUBLIC_FLAGS } from '../public-flags';

/** TFT tools (the « TFT » tab of the top bar opens the first one). */
export const TFT_TOOLS: readonly LolTool[] = [
  // « Soon » until the statistics are public (TFT_STATS_PUBLIC).
  { id: 'comps', labelKey: 'TFTDATA.NAV.COMPS', path: '/tft/compositions', icon: 'list', ...(PUBLIC_FLAGS.tftStats ? {} : { badgeKey: 'TFTDATA.NAV.SOON' }) },
  { id: 'champions', labelKey: 'TFTDATA.NAV.CHAMPIONS', path: '/tft/champions', icon: 'star-line' },
  { id: 'items', labelKey: 'TFTDATA.NAV.ITEMS', path: '/tft/objets', icon: 'sword' },
  { id: 'builder', labelKey: 'TFTDATA.NAV.BUILDER', path: '/tft/team-builder', icon: 'hexagon' },
];

/** The beginner's guide (`/tft`): fragments match its section ids. */
export const TFT_GUIDE_GROUPS: readonly LolGuideGroup[] = [
  {
    id: 'guide',
    labelKey: 'TFTDATA.NAV.GUIDE',
    path: '/tft',
    items: [
      { fragment: 'WhatIsTFT', labelKey: 'TFT.TITLE0' },
      { fragment: 'Structure', labelKey: 'TFT.TITLE1' },
      { fragment: 'Structure_Damage', labelKey: 'TFTGUIDE.DAMAGE.TITLE' },
      { fragment: 'Concepts', labelKey: 'TFT.TITLE2' },
      { fragment: 'Concepts_Combat', labelKey: 'TFTGUIDE.COMBAT.TITLE' },
      { fragment: 'Concepts_Unlocks', labelKey: 'TFTGUIDE.UNLOCKS.TITLE' },
      { fragment: 'Concepts_Economy', labelKey: 'TFT.SUBTITLE6' },
      { fragment: 'Concepts_Level', labelKey: 'TFTGUIDE.LEVEL.TITLE' },
      { fragment: 'Concepts_Odds', labelKey: 'TFTGUIDE.ODDS.TITLE' },
      { fragment: 'Understand', labelKey: 'TFTGUIDE.UNDERSTAND.TITLE' },
      { fragment: 'Mistakes', labelKey: 'TFTGUIDE.MISTAKES.TITLE' },
      { fragment: 'Tips', labelKey: 'TFT.TITLE9' },
      { fragment: 'Routine', labelKey: 'TFTGUIDE.ROUTINE.TITLE' },
    ],
  },
];
