import React, { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import AppText from './AppText';
import { GLOW_STYLE_BY_INTENSITY } from './PlayerAvatar';
import { useThemeMode } from '../context/ThemeModeContext';
import { glowLayers } from '../lib/avatarGlow';
import { injuryChipLetter, type InjuryChipView } from '../lib/injuryChip';

/** The fields the chip draws; a roster row passes just these. */
type InjuryChipLike = Pick<InjuryChipView, 'tone' | 'text' | 'ariaLabel' | 'pulse'> & Partial<Pick<InjuryChipView, 'kind'>>;
import { useMotion } from '../lib/useMotion';
import { radii, spacing, FS } from '../theme';

/** The chip's halo: the prestige-glow technique (stacked faint layers, withRepeat opacity), gated by useMotion().ambient. Decorative only. */
function ChipGlow({ color }: { color: string }) {
  const { spread, peakOpacity, durationMs } = GLOW_STYLE_BY_INTENSITY.subtle;
  const pulse = useSharedValue(0);
  const { ambient } = useMotion();
  useEffect(() => {
    if (!ambient) {
      pulse.value = 0.5;
      return;
    }
    pulse.value = 0;
    pulse.value = withRepeat(withTiming(1, { duration: durationMs, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [pulse, durationMs, ambient]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: 0.4 + pulse.value * 0.6 }));
  const layers = glowLayers(spread * 1.6, peakOpacity);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, animatedStyle]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {layers.map((layer) => (
        <View
          key={layer.spread}
          style={{ position: 'absolute', left: -layer.spread, right: -layer.spread, top: -layer.spread, bottom: -layer.spread, borderRadius: radii.pill, backgroundColor: color, opacity: layer.opacity }}
        />
      ))}
    </Animated.View>
  );
}

/**
 * The injury chip (twin of web-next components/InjuryChip.tsx; coridian_, 2026-12-18): a medical glyph plus short status
 * text ("IR | ? wks", "Out", "Doubtful", "Questionable"). Red (colors.injury) for IR / PUP / Out / Doubtful, yellow
 * (colors.injuryQuestionable) for Questionable. Red is allowed for THIS chip and its glyph only. With `onToggle` it is
 * the one control that opens the injury panel (44pt target); without it, a static label.
 */
export default function InjuryChip({ chip, expanded, onToggle, testID = 'injury-chip', compact = false }: { chip: InjuryChipLike; expanded?: boolean; onToggle?: () => void; testID?: string; /** Small enough to sit on a line of text: no icons, a tap area larger than its face, and just the letter on a narrow phone. */ compact?: boolean }) {
  const { colors } = useThemeMode();
  const color = chip.tone === 'danger' ? colors.injury : colors.injuryQuestionable;
  const fill = chip.tone === 'danger' ? colors.injuryMuted : colors.injuryQuestionableMuted;
  const face = useMemo(() => ({ backgroundColor: fill, borderColor: color }), [fill, color]);
  const narrow = useWindowDimensions().width < 370;
  const text = (compact && narrow && chip.kind ? injuryChipLetter(chip.kind) : null) ?? chip.text;
  const body = (
    <View style={[styles.face, compact ? styles.faceCompact : null, face]}>
      {compact ? null : <Ionicons name="medkit" size={14} color={color} />}
      <AppText style={[styles.text, { color }]} importantForAccessibility="no">{text}</AppText>
      {onToggle && !compact ? <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={color} /> : null}
    </View>
  );
  const wrapped = (
    <View style={styles.glowBox}>
      {chip.pulse ? <ChipGlow color={colors.injuryGlow} /> : null}
      {body}
    </View>
  );
  if (!onToggle) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={chip.ariaLabel} testID={testID}>
        {wrapped}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={chip.ariaLabel}
      accessibilityHint={expanded ? 'Hides the injury details' : 'Shows the injury details'}
      accessibilityState={{ expanded: expanded === true }}
      hitSlop={compact ? { top: 12, bottom: 12, left: 8, right: 8 } : { top: 8, bottom: 8, left: 4, right: 4 }}
      style={compact ? undefined : styles.target}
      testID={testID}
    >
      {wrapped}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 44pt minimum touch target around the 28pt pill.
  target: { minHeight: 44, justifyContent: 'center' },
  glowBox: { alignSelf: 'flex-start' },
  face: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: radii.pill, borderWidth: 1 },
  faceCompact: { minHeight: 22, paddingHorizontal: spacing.sm },
  text: { fontSize: FS.caption, fontWeight: '800' },
});
