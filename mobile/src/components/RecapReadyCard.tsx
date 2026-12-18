import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import type { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import IconCircle from './IconCircle';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * "Week N League Recap is ready / Tap to see this week's storylines" card —
 * originally AlertsScreen-only (coridian_'s brief), now shared so Dashboard
 * can render the exact same proven pattern for its own "new, unopened
 * recap" module instead of inventing a second visual language for the same
 * idea (Magna Carta §44: shared component first). AlertsScreen's own
 * rendering is unchanged — same AnimatedCard+IconCircle+chevron shape, same
 * styles, just extracted here so both call sites stay byte-for-byte
 * identical in appearance.
 */
export default function RecapReadyCard({
  week,
  onPress,
  title,
  subtitle,
  icon = 'newspaper-outline',
}: {
  week: number;
  onPress: () => void;
  /** Override for the Weekly Roundup twin of this card (same shape, different destination). */
  title?: string;
  subtitle?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale onPress={onPress}>
      <AnimatedCard glow style={styles.recapCard}>
        <IconCircle name={icon} color={colors.accent} size={36} style={styles.recapIconDisc} />
        <View style={styles.recapTextGroup}>
          <AppText style={styles.recapTitle}>{title ?? `Week ${week} League Recap is ready`}</AppText>
          <AppText style={styles.recapSubtitle}>{subtitle ?? "Tap to see this week's storylines"}</AppText>
        </View>
        <Icon name="chevron-right" size="md" color={colors.textTertiary} />
      </AnimatedCard>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    recapCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    recapIconDisc: { marginRight: spacing.sm },
    recapTextGroup: { flex: 1 },
    recapTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    recapSubtitle: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  });
}
