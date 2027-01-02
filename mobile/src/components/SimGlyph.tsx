import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';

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
  trophy: 'trophy-outline',
  clock: 'time-outline',
  calendar: 'calendar-outline',
  people: 'people-outline',
  shuffle: 'shuffle',
  helmet: 'american-football-outline', // placeholder: SimGlyph paints the helmet path itself
  shield: 'shield-checkmark-outline',
  gavel: 'hammer-outline',
  scoring: 'calculator-outline',
  bench: 'albums-outline',
  lock: 'lock-closed-outline',
  link: 'link-outline',
  settings: 'options-outline',
  draft: 'grid-outline',
};

/** Football helmet, side view facing right: shell, facemask bars and the ear hole (twin of web's SimGlyph `helmet`). */
const HELMET_PATH = 'M2.5 12.5V8.3A5.5 5.3 0 0 1 8 3a5.5 5.3 0 0 1 5.5 5.3v1.2h-4V12H5.2A2.7 2.7 0 0 1 2.5 9.8M9.5 9.5v3.5M13.5 9.5V13M9.5 11.3h4M9.5 13h4M5.5 8v.1';

export default function SimGlyph({ name, color, size = 16 }: { name: SimGlyphName; color: string; size?: number }) {
  if (name === 'helmet') {
    // Same 16px path as web's SimGlyph, 1.5 stroke.
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <Path d={HELMET_PATH} />
      </Svg>
    );
  }
  return <Ionicons name={SIM_GLYPH_ICONS[name]} size={size} color={color} />;
}
