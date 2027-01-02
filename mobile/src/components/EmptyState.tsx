import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import GlassCard from './GlassCard';

import Button from './Button';
import HelpLink from './HelpLink';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The one empty state, the twin of web-next's EmptyState: a glass card with a bold title that says the fact in plain words,
 * one quieter line for what will show up here or why it is empty and, only when a real next step exists, ONE button under
 * it. No icon. `actionVariant="secondary"` is the quiet outline for a step that only moves around.
 */
export default function EmptyState({
  title,
  subtitle,
  actionLabel,
  onPressAction,
  actionVariant,
  secondaryLabel,
  onPressSecondary,
  helpTopic,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onPressAction?: () => void;
  actionVariant?: 'primary' | 'secondary';
  /** Optional lightweight text link under the primary action — for a
   * secondary path (e.g. "Don't have a league yet?") that shouldn't compete
   * visually with the main CTA button above it. */
  secondaryLabel?: string;
  onPressSecondary?: () => void;
  /** Adds the shared help link (for empties that may be a bug, not just "nothing yet"). */
  helpTopic?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <GlassCard style={styles.container}>
      <View style={styles.body}>
        <AppText style={styles.title}>{title}</AppText>
        {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
        {actionLabel && onPressAction ? (
          <Button label={actionLabel} onPress={onPressAction} variant={actionVariant} size="sm" style={styles.button} />
        ) : null}
        {secondaryLabel && onPressSecondary ? (
          <PressableScale onPress={onPressSecondary} hitSlop={8} style={styles.secondaryLink}>
            <AppText style={styles.secondaryLinkText}>{secondaryLabel}</AppText>
          </PressableScale>
        ) : null}
        {helpTopic ? <HelpLink context={{ topic: helpTopic }} style={{ alignSelf: 'flex-start' }} /> : null}
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Web: px-4 py-5, gap-1, items-start. Stretch so centered screen wrappers still give a full-width card.
    container: { alignSelf: 'stretch', paddingVertical: spacing.lg },
    body: { minWidth: 0, alignItems: 'flex-start', gap: spacing.xs },
    title: { fontSize: FS.titleSm, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    button: { marginTop: spacing.sm, alignSelf: 'flex-start' },
    secondaryLink: { marginTop: spacing.sm, padding: spacing.xs },
    secondaryLinkText: {
      fontSize: FS.label,
      fontWeight: '600',
      color: colors.textTertiary,
      textDecorationLine: 'underline',
    },
  });
}
