import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import GlassCard from './GlassCard';
import { Ionicons } from '@expo/vector-icons';

import Button from './Button';
import HelpLink from './HelpLink';
import { useThemeMode } from '../context/ThemeModeContext';
import { topicColor } from '../lib/destinationAccent';
import type { Topic } from '../lib/topicColors';
import { spacing, type ThemeColors, FS } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The one empty state, matching web-next's EmptyState (2026-10-27 parity):
 * no card: the icon in a soft accent ring (web StateIconRing), a bold title, a muted one-line
 * reason and, when there is a next step, a small button.
 */
export default function EmptyState({
  icon,
  title,
  subtitle,
  actionLabel,
  onPressAction,
  actionVariant,
  secondaryLabel,
  onPressSecondary,
  helpTopic,
  topic,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onPressAction?: () => void;
  actionVariant?: 'primary';
  /** Optional lightweight text link under the primary action — for a
   * secondary path (e.g. "Don't have a league yet?") that shouldn't compete
   * visually with the main CTA button above it. */
  secondaryLabel?: string;
  onPressSecondary?: () => void;
  /** Adds the shared help link (for empties that may be a bug, not just "nothing yet"). */
  helpTopic?: string;
  /** The page topic (lib/topicColors.ts) that colours the glyph. */
  topic?: Topic;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <GlassCard style={styles.container}>
      {icon ? (
        <View style={styles.ring} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name={icon} size={22} color={topic ? topicColor(colors, topic) : colors.accent} />
        </View>
      ) : null}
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
    // Web: px-4 py-6, gap-1, items-start. Stretch so centered screen wrappers
    // still give a full-width card.
    container: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingVertical: spacing.lg,
      gap: spacing.md,
    },
    ring: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentMuted },
    body: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: spacing.xs },
    title: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 19 },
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
