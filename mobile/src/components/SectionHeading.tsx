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
  count,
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
  /** Legacy flag, ignored: every heading is the one primary-colour style (module 5). */
  sentenceCase?: boolean;
  /** Optional count on the right of the title row (15 muted), e.g. 9 on Starters. */
  count?: number | string | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.wrap, { marginTop: topGap }]}>
      <View style={styles.row}>
        {icon ? <Ionicons name={icon} size={TILE_GLYPH} color={iconColor ?? (topic ? topicColor(colors, topic) : colors.accent)} style={styles.icon} /> : null}
        <AppText style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </AppText>
        {info}
        {count != null || right ? (
          <View style={styles.right}>
            {count != null ? <AppText style={styles.count} testID="section-count">{count}</AppText> : null}
            {right}
          </View>
        ) : null}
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
      // Module 5, same as web: 20, bold, primary text color, normal case.
      fontSize: FS.title,
      fontWeight: '700',
      color: colors.textPrimary,
      letterSpacing: 0,
    },
    right: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    count: { fontSize: FS.body, color: colors.textTertiary, fontVariant: ['tabular-nums'] },
    caption: { fontSize: FS.label, color: colors.textTertiary },
  });
}
