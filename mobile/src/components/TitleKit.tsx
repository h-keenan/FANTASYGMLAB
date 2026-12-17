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
export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.sectionRow}>
      <AppText testID={PRIMITIVE_TEST_IDS.sectionTitle} style={styles.sectionTitle} accessibilityRole="header">
        {children}
      </AppText>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    largeTitle: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    sectionTitle: { flexShrink: 1, fontSize: FS.title, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    right: { marginLeft: 'auto' },
  });
}
