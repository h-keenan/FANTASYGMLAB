import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import type { InjuryChipView } from '../lib/injuryChip';

/** The fields the chip draws; a roster row passes just these. */
type InjuryChipLike = Pick<InjuryChipView, 'tone' | 'text' | 'ariaLabel' | 'pulse'>;
import { FS } from '../theme';

/**
 * The injury chip (twin of web-next components/InjuryChip.tsx; coridian_, 2026-12-18): a medical glyph plus short status
 * text ("IR | ? wks", "Out", "Doubtful", "Questionable"). Red (colors.injury) for IR / PUP / Out / Doubtful, yellow
 * (colors.injuryQuestionable) for Questionable. Red is allowed for THIS chip and its glyph only. With `onToggle` it is
 * the one control that opens the injury panel (44pt target); without it, a static label.
 */
export default function InjuryChip({ chip, expanded, onToggle, testID = 'injury-chip' }: { chip: InjuryChipLike; expanded?: boolean; onToggle?: () => void; testID?: string }) {
  const { colors } = useThemeMode();
  const color = chip.tone === 'danger' ? colors.injury : colors.injuryQuestionable;
  const face = useMemo(() => ({}), []);
  const body = (
    <View style={[styles.face, face]}>
      <Ionicons name="medkit" size={14} color={color} />
      <AppText style={[styles.text, { color }]} importantForAccessibility="no">{chip.text}</AppText>
      {onToggle ? <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={color} /> : null}
    </View>
  );
  const wrapped = (
    <View style={styles.glowBox}>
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
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      style={styles.target}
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
  face: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { fontSize: FS.caption, fontWeight: '700' },
});
