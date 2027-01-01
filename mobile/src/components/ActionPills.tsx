import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import type { IconName } from '../lib/iconNames';
import { FS, fontWeights, layout, radii, spacing, type ThemeColors } from '../theme';

export type ActionPill = {
  key: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
  /** A toggle (Watch): reports pressed to the screen reader; the name never changes. */
  pressed?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

/**
 * One row of icon + label pills, 44 tall, sharing the width equally (player pop-up: Watch, Compare, Full page; friends lobby: Invite,
 * Copy code, Chat). Only the pills passed in are drawn. Twin: web-next/src/components/ui/ActionPills.tsx.
 */
export default function ActionPills({ pills }: { pills: ActionPill[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (pills.length === 0) return null;
  return (
    <View style={styles.row}>
      {pills.map((p) => (
        <PressableScale
          key={p.key}
          onPress={p.onPress}
          disabled={p.disabled}
          accessibilityRole="button"
          accessibilityLabel={p.accessibilityLabel ?? p.label}
          accessibilityState={p.pressed === undefined ? { disabled: Boolean(p.disabled) } : { disabled: Boolean(p.disabled), selected: p.pressed }}
          testID={p.testID}
          style={[styles.pill, p.pressed ? styles.pillOn : null]}
        >
          <Icon name={p.icon} size="md" color={colors.accent} />
          <AppText style={styles.label} numberOfLines={1}>
            {p.label}
          </AppText>
        </PressableScale>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', gap: spacing.sm },
    pill: {
      flex: 1,
      minWidth: 0,
      minHeight: layout.roundButton,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      backgroundColor: colors.accentMuted,
    },
    pillOn: { borderWidth: 1, borderColor: colors.accent },
    label: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary, flexShrink: 1 },
  });
}
