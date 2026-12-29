import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { normalizeTagTone, PRIMITIVE_TEST_IDS, type TagTone } from '../lib/uiPrimitives';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * Small rounded status tag, sentence case (batch-1 primitive; twin of web-next components/ui/Tag.tsx).
 * Green positive, amber caution, neutral, accent. Never red: any red-ish tone is mapped to amber by
 * `normalizeTagTone`. One fact per tag, two per row at most. A tag is ONE line that never wraps (labels are short on purpose), and `count`
 * makes it a round, centered count badge (min-width, tabular numerals) for a bare number such as the News total.
 */
export default function Tag({
  label,
  tone = 'neutral',
  count = false,
  style,
  testID = PRIMITIVE_TEST_IDS.tag,
}: {
  label: string;
  tone?: TagTone | string;
  count?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(), []);
  const color = toneColor(normalizeTagTone(tone), colors);
  return (
    <View testID={testID} style={[styles.pill, !count && styles.padded, { backgroundColor: withAlpha(color, 0.16) }, count && styles.count, style]}>
      <AppText style={[styles.text, count && styles.countText, { color }]}>{label}</AppText>
    </View>
  );
}

function toneColor(tone: TagTone, colors: ThemeColors): string {
  switch (tone) {
    case 'positive':
      return colors.success;
    case 'caution':
      return colors.warning;
    case 'accent':
      return colors.accent;
    default:
      return colors.textSecondary;
  }
}

function createStyles() {
  return StyleSheet.create({
    // Same pill as the website's Tag: 16% tint of the tone, 10pt side padding, one line.
    pill: { alignSelf: 'flex-start', flexShrink: 0, borderRadius: radii.pill, paddingVertical: 2 },
    padded: { paddingHorizontal: spacing.sm },
    count: { minWidth: spacing.xl, height: spacing.xl, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
    text: { fontSize: FS.label, fontWeight: '600', textAlign: 'center' },
    countText: { fontVariant: ['tabular-nums'] },
  });
}
