import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { useThemeMode } from '../../context/ThemeModeContext';
import { tint } from '../../lib/deskView';
import { MOTION_MS } from '../../lib/motion';
import { TEAM_COLORS } from '../../lib/teamColors';
import type { DeskPictureLayout } from '../../lib/deskLayout';
import { HEADLINE_SCRIM_REACH, SCRIM, TOP_SCRIM_HEIGHT, TOP_SCRIM_HOLD } from '../../lib/deskScrim';

/*
 * THE one component that draws the Desk's picture, and the only place the Desk uses a gradient (the scrims that keep text readable
 * over the picture). Founder decision 2026-12-28, app Desk only: scripts/check_look.mjs lists this file in ALLOWED_FILES.
 *
 * Swapping the artwork is the PICTURES table below. The pictures are one image each (window, stadium, desk); the headline sits
 * over the stadium, so it needs a scrim: dark in dark mode (white text), pale in light mode (dark text). Measured against the
 * artwork at 390 wide: headline text 9:1 or better, the green +points token 4.5:1 or better (HERO_GREEN in light), header 6.9:1.
 */

const PICTURES = {
  dark: { phone: require('../../../assets/desk/home_phone.jpg'), tablet: require('../../../assets/desk/home_tablet.jpg') },
  light: { phone: require('../../../assets/desk/home-day_phone.jpg'), tablet: require('../../../assets/desk/home-day_tablet.jpg') },
} as const;
/** Behind opened Desk pages only (the game page). */
export const PAGE_PICTURES = {
  dark: require('../../../assets/desk/stad_phone.jpg'),
  light: require('../../../assets/desk/stad-day_phone.jpg'),
} as const;


/** The green "+7.4" over the picture: darker than the theme green in light mode, which sits on a pale scrim. */
export const HERO_GREEN = { dark: '#30d158', light: '#0e6527' } as const;

/** Colors the picture ends in, so a pull past the bottom edge is not a seam. */
export const DESK_BOTTOM = { dark: '#120b0d', light: '#d9c4ab' } as const;

export default function DeskBackdrop({ layout, flashTeam, flashKey }: { layout: DeskPictureLayout; flashTeam: string | null; flashKey: number }) {
  const { isDark } = useThemeMode();
  const mode = isDark ? 'dark' : 'light';
  const source = PICTURES[mode][layout.tablet ? 'tablet' : 'phone'];
  const sc = SCRIM[mode];
  const scrim = sc.rgb.join(',');
  const headlineTop = Math.max(0, layout.windowEnd - HEADLINE_SCRIM_REACH);
  return (
    <View pointerEvents="none" style={[styles.fill, { height: layout.height }]} testID="desk-backdrop" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={0} />
      {/* top: keeps the header readable over the sky and the lights */}
      <LinearGradient colors={[`rgba(${scrim},${sc.top})`, `rgba(${scrim},${sc.top})`, `rgba(${scrim},0)`]} locations={[0, TOP_SCRIM_HOLD / TOP_SCRIM_HEIGHT, 1]} style={[styles.abs, { top: 0, height: TOP_SCRIM_HEIGHT }]} />
      {/* headline: the stronger the picture behind the words, the stronger this is */}
      <LinearGradient
        colors={[`rgba(${scrim},${sc.headline[0]})`, `rgba(${scrim},${sc.headline[1]})`, `rgba(${scrim},${sc.headline[2]})`]}
        locations={[...sc.headlineLocations]}
        style={[styles.abs, { top: headlineTop, height: layout.windowEnd - headlineTop + 8 }]}
      />
      <LightsFlash team={flashTeam} flashKey={flashKey} height={Math.max(80, layout.windowEnd * 0.3)} />
    </View>
  );
}

/** The lights flash the team's color once when one of your starters scores. No flash under Reduce Motion (the headline still changes). */
function LightsFlash({ team, flashKey, height }: { team: string | null; flashKey: number; height: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (!team || flashKey === 0) return;
    p.value = 0;
    p.value = withSequence(withTiming(1, { duration: MOTION_MS.instant, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: MOTION_MS.slow, easing: Easing.in(Easing.quad) }));
    return () => cancelAnimation(p);
  }, [team, flashKey, p]);
  const style = useAnimatedStyle(() => ({ opacity: p.value }));
  if (!team) return null;
  return <Animated.View style={[styles.abs, { top: 0, height, backgroundColor: tint(TEAM_COLORS[team] ?? null, 0.55) }, style]} testID="lights-flash" />;
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  abs: { position: 'absolute', left: 0, right: 0 },
});
