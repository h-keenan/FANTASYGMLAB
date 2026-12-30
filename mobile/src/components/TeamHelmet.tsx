import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { HELMET_EAR, HELMET_MASK, HELMET_RIM, HELMET_SHELL, HELMET_SHINE, HELMET_STRIPE, HELMET_VIEW, teamHelmetColors } from '../lib/teamHelmet';

/**
 * A team's mark: our own plain helmet in its colours (lib/teamHelmet.ts), never an NFL logo. Decorative: the team code or name beside it
 * is what is read out. Renders nothing for a team we do not know. `size` is the width; `onDark` = it sits on
 * a face that is dark in both themes (the score boxes). Twin: web-next components/ui/TeamHelmet.tsx.
 */
export default function TeamHelmet({ team, size = 22, onDark }: { team: string | null | undefined; size?: number; onDark?: boolean }) {
  const { isDark } = useThemeMode();
  const c = teamHelmetColors(team);
  if (!c) return null;
  const rim = isDark || onDark ? HELMET_RIM.dark : HELMET_RIM.light;
  const { x, y, w, h } = HELMET_VIEW;
  return (
    <Svg width={size} height={(size * h) / w} viewBox={`${x} ${y} ${w} ${h}`} fill="none" strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {HELMET_MASK.map((d) => <Path key={`rim${d}`} d={d} stroke={rim} strokeWidth={4.6} />)}
      {HELMET_MASK.map((d) => <Path key={d} d={d} stroke={c.trim} strokeWidth={3} />)}
      <Path d={HELMET_SHELL} fill={c.shell} stroke={rim} strokeWidth={1.6} />
      <Path d={HELMET_STRIPE} fill={c.trim} />
      <Path d={HELMET_SHINE} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={2.6} />
      <Circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.outer} fill={c.trim} />
      <Circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.inner} fill={c.shell} />
    </Svg>
  );
}
