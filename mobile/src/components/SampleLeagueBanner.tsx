import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  SAMPLE_BANNER_BODY,
  SAMPLE_BANNER_TITLE,
  SAMPLE_CONNECT_BODY,
  SAMPLE_CONNECT_TITLE,
  SAMPLE_CTA_LABEL,
} from '../lib/sampleLeague';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * Persistent "Sample league" label + connect CTA, shown above every tab of
 * the sample league. Web twin: web-next/src/components/SampleLeagueBanner.tsx.
 */
export default function SampleLeagueBanner({ onConnect }: { onConnect: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap} accessibilityRole="summary" testID="sample-banner">
      <View style={styles.text}>
        <ToneBadge label={SAMPLE_BANNER_TITLE} color={colors.accent} />
        <AppText style={styles.body}>{SAMPLE_BANNER_BODY}</AppText>
      </View>
      <Button label={SAMPLE_CTA_LABEL} onPress={onConnect} size="sm" />
    </View>
  );
}

/** The closing module of a sample tab: what the real thing shows, with the one way to get it. Web twin: SampleConnectModule. */
export function SampleConnectModule({ onConnect }: { onConnect: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.module} testID="sample-connect-module">
      <AppText style={styles.moduleTitle}>{SAMPLE_CONNECT_TITLE}</AppText>
      <AppText style={styles.body}>{SAMPLE_CONNECT_BODY}</AppText>
      <Button label={SAMPLE_CTA_LABEL} onPress={onConnect} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  const card = {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.surface,
  } as const;
  return StyleSheet.create({
    // One row: label and note (wraps, never cut) on the left, the CTA on the right.
    wrap: { ...card, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
    text: { flex: 1, minWidth: 0, gap: 2 },
    module: { ...card, gap: spacing.sm, padding: spacing.md },
    moduleTitle: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
  });
}
