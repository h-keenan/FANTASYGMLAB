import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The one section title: UPPERCASE, display weight, primary text color (owner decision 1;
 * web `SectionHeading` / --type-section-title).
 * Optional accent icon, a muted `caption` line under it, and a `right` slot
 * (a total, a link). Replaces the seven screen-local uppercase kicker
 * restyles (DraftCenter, TeamRoster, MyTeam, TradeFinder, More, Waivers) and
 * the old Title Case icon heading. `topGap` is the space above it inside a
 * scroll column.
 */
export default function SectionHeading({
  title,
  icon,
  iconColor,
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
  caption?: string | null;
  right?: React.ReactNode;
  /** The module's one InfoMark ("?"), rendered inline directly after the title. */
  info?: React.ReactNode;
  topGap?: number;
  /** Sentence-case, accent-colored label ("Also today") instead of the uppercase title. */
  sentenceCase?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.wrap, { marginTop: topGap }]}>
      <View style={styles.row}>
        {icon ? <Ionicons name={icon} size={16} color={iconColor ?? colors.accent} style={styles.icon} /> : null}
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
      // Web --type-section-title: display weight, primary text color, uppercase, 0.02em tracking.
      // Web scales 21.6px at phone width; 17 keeps one-line titles inside the app's denser cards.
      fontSize: FS.titleSm,
      fontWeight: '900',
      color: colors.textPrimary,
      textTransform: 'uppercase',
      letterSpacing: 0.35,
    },
    titleSentence: { textTransform: 'none', letterSpacing: 0, color: colors.accent },
    right: { marginLeft: 'auto' },
    caption: { fontSize: FS.label, color: colors.textTertiary },
  });
}
