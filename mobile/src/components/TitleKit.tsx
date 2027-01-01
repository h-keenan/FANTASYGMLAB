import TabIcon from './TabIcon';
import { topicColor } from '../lib/destinationAccent';
import type { TabIconName } from '../lib/tabIcons';
import { TILE_GLYPH, type Topic } from '../lib/topicColors';
import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { PRIMITIVE_TEST_IDS } from '../lib/uiPrimitives';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Sentence-case page title at the 34pt `display` size (batch-1 primitive; twin of web-next components/ui/TitleKit.tsx).
 * No caps, no eyebrow. Top-level screens open with this ("My leagues").
 */
export function LargeTitle({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <AppText testID={PRIMITIVE_TEST_IDS.largeTitle} style={[styles.largeTitle, style]} accessibilityRole="header">
      {children}
    </AppText>
  );
}

/**
 * Sentence-case section heading ("All leagues") with an optional right slot (a count, a link). The older
 * SectionHeading stays for screens not yet migrated; this is the default for new and restyled screens.
 */
export function SectionTitle({ children, right, count, icon, topic }: { children: React.ReactNode; right?: React.ReactNode; /** Optional count on the right (15 muted): 9 on Starters. */ count?: number | string | null; /** A registry glyph before the title, in the topic colour. Only for a title that stands alone or heads a card; never beside a player photo. */ icon?: TabIconName; /** The page topic (lib/topicColors.ts) that colours `icon`. */ topic?: Topic }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.sectionRow}>
      <View style={styles.titleWrap}>
        {icon ? <TabIcon name={icon} color={topicColor(colors, topic ?? 'today')} size={TILE_GLYPH} /> : null}
        <AppText testID={PRIMITIVE_TEST_IDS.sectionTitle} style={styles.sectionTitle} accessibilityRole="header">
          {children}
        </AppText>
      </View>
      {count != null || right ? (
        <View style={styles.right}>
          {count != null ? <AppText style={styles.count} testID="section-count">{count}</AppText> : null}
          {right}
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    largeTitle: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    sectionTitle: { flexShrink: 1, fontSize: FS.title, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    titleWrap: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    right: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    count: { fontSize: FS.body, color: colors.textTertiary, fontVariant: ['tabular-nums'] },
  });
}
