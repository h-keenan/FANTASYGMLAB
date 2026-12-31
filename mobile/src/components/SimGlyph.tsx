import React from 'react';
import { Ionicons } from '@expo/vector-icons';

import type { SimGlyphName } from '../lib/simGame';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** The glyph per game section/status (mirrors web-next's SimGlyph, which draws the same names as inline SVG). */
export const SIM_GLYPH_ICONS: Record<SimGlyphName, IconName> = {
  matchup: 'flash',
  checklist: 'checkbox-outline',
  waiver: 'add-circle-outline',
  bye: 'calendar-outline',
  injury: 'medkit-outline',
  trade: 'swap-horizontal',
  standings: 'podium-outline',
  hot: 'flame',
  cold: 'snow-outline',
  league: 'globe-outline',
  team: 'shield-outline',
  check: 'checkmark',
  alert: 'warning-outline',
  spark: 'sparkles',
  trophy: 'trophy-outline',
  clock: 'time-outline',
  calendar: 'calendar-outline',
  people: 'people-outline',
  shuffle: 'shuffle',
  robot: 'hardware-chip-outline',
  shield: 'shield-checkmark-outline',
  gavel: 'hammer-outline',
  scoring: 'calculator-outline',
  bench: 'albums-outline',
  lock: 'lock-closed-outline',
  link: 'link-outline',
  settings: 'options-outline',
  draft: 'grid-outline',
};

export default function SimGlyph({ name, color, size = 16 }: { name: SimGlyphName; color: string; size?: number }) {
  return <Ionicons name={SIM_GLYPH_ICONS[name]} size={size} color={color} />;
}
