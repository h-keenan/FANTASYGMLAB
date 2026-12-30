import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import AppText from './AppText';
import { MOTION_MS } from '../lib/motion';
import { useThemeMode } from '../context/ThemeModeContext';
import type { FactTone, FairnessMeter } from '../lib/playerAnatomy';
import { spacing, type ThemeColors, FS } from '../theme';

export function toneColor(tone: FactTone, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.textSecondary; // a trade that favours them is plain grey, never red (Apple dark: no red verdicts)
    case 'warning': return colors.warning;
    case 'accent': return colors.accent;
    default: return colors.textTertiary;
  }
}

/**
 * THE fairness meter row: a centre-anchored track, a fill from the centre to the marker, and the label. A live edit
 * glides the marker (layout animation; reduced motion snaps). Used by TradeCompactCard (read-only) and TradeScale (the
 * builder). Twin of web-next ui/FairnessMeterRow.tsx.
 */
export default function FairnessMeterRow({ meter, accessibilityLabel }: { meter: FairnessMeter; accessibilityLabel?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // The marker glides on the UI thread (Reanimated), not with LayoutAnimation: nothing is armed for "the next layout", so nothing else can
  // animate by accident and nothing depends on a render that may be discarded. Instant under Reduce Motion.
  const reduced = useReducedMotion();
  const pos = useSharedValue(meter.position);
  useEffect(() => {
    pos.value = reduced ? meter.position : withTiming(meter.position, { duration: MOTION_MS.fast, easing: Easing.out(Easing.cubic) });
  }, [meter.position, reduced, pos]);
  const fillStyle = useAnimatedStyle(() => ({ left: `${Math.min(0.5, pos.value) * 100}%`, width: `${Math.abs(pos.value - 0.5) * 100}%` }));
  const markerStyle = useAnimatedStyle(() => ({ left: `${pos.value * 100}%` }));
  const color = toneColor(meter.tone, colors);
  return (
    <View style={styles.meterRow} testID="fairness-meter">
      <View style={styles.track} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel ?? meter.description}>
        <Animated.View style={[styles.fill, { backgroundColor: color }, fillStyle]} testID="fairness-fill" />
        <View style={styles.mid} />
        <Animated.View style={[styles.marker, { backgroundColor: color, borderColor: colors.surfaceSolid }, markerStyle]} testID="fairness-marker" />
      </View>
      <AppText style={[styles.verdict, { color }]} testID="fairness-label" accessibilityLiveRegion="polite">{meter.label}</AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    meterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.border, justifyContent: 'center' },
    fill: { position: 'absolute', top: 0, height: 8, borderRadius: 4, opacity: 0.55 },
    mid: { position: 'absolute', left: '50%', width: 2, height: 14, marginLeft: -1, backgroundColor: colors.textTertiary },
    marker: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, borderWidth: 2 },
    verdict: { fontSize: FS.caption, fontWeight: '800', flexShrink: 1, textAlign: 'right' },
  });
}
