import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import { topicColor } from '../lib/destinationAccent';
import { TILE_GLYPH, type Topic } from '../lib/topicColors';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The one section title: normal case, bold, primary text color (the Apple dark look; web `SectionHeading`).
 * Optional accent icon, a muted `caption` line under it, and a `right` slot
 * (a total, a link). Replaces the seven screen-local kicker
 * restyles (DraftCenter, TeamRoster, MyTeam, TradeFinder, More, Waivers) and
 * the old Title Case icon heading. `topGap` is the space above it inside a
 * scroll column.
 */
export default function SectionHeading({
  title,
  icon,
  iconColor,
  topic,
  caption,
  right,
  info,
  topGap = 0,
  sentenceCase = false,
}: {
  title: string;
  icon?: IconName;
  /** Tint for the icon (a semantic theme color); defaults to the accent. */
  iconColor?: string;
  /** The page topic (lib/topicColors.ts) that colours the icon; an explicit `iconColor` wins. */
  topic?: Topic;
  caption?: string | null;
  right?: React.ReactNode;
  /** The module's one InfoMark ("?"), rendered inline directly after the title. */
  info?: React.ReactNode;
  topGap?: number;
  /** The accent-colored variant ("Also today") instead of the primary-colored title. */
  sentenceCase?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.wrap, { marginTop: topGap }]}>
      <View style={styles.row}>
        {icon ? <Ionicons name={icon} size={TILE_GLYPH} color={iconColor ?? (topic ? topicColor(colors, topic) : colors.accent)} style={styles.icon} /> : null}
        <AppText style={[styles.title, sentenceCase && styles.titleSentence]} numberOfLines={1} accessibilityRole="header">
          {title}
        </AppText>
        {info}
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
      {caption ? <AppText style={styles.caption}>{caption}</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { marginBottom: spacing.sm, gap: 2 },
    row: { flexDirection: 'row', alignItems: 'center' },
    icon: { marginRight: spacing.xs },
    title: {
      flexShrink: 1,
      // Web --type-app-section-title: bold, primary text color, normal case.
      fontSize: FS.titleSm,
      fontWeight: '700',
      color: colors.textPrimary,
      letterSpacing: 0,
    },
    titleSentence: { color: colors.accent },
    right: { marginLeft: 'auto' },
    caption: { fontSize: FS.label, color: colors.textTertiary },
  });
}
