import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, fontWeights, layout, spacing, type ThemeColors } from '../theme';

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  /** What picking it does, in one plain line. */
  hint?: string;
}

/**
 * THE drop-down of the app: the shared frosted Sheet holding one card of options, the picked one checked. Filters, view selects, Value
 * view and Team direction all use it, so every drop-down looks and closes the same way.
 */
export default function PickerSheet<T extends string>({
  open,
  onClose,
  title,
  description,
  options,
  value,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  options: ReadonlyArray<PickerOption<T>>;
  /** Null: nothing picked yet. */
  value: T | null;
  onPick: (next: T) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Sheet open={open} onClose={onClose} title={title} description={description}>
      <GlassCard padding="none">
        {options.map((option, i) => {
          const active = option.value === value;
          return (
            <PressableScale
              key={option.value}
              style={i > 0 ? [styles.row, styles.divider] : styles.row}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={option.hint ? `${option.label}. ${option.hint}` : option.label}
              haptic="select"
              onPress={() => {
                onPick(option.value);
                onClose();
              }}
            >
              <View style={styles.text}>
                <AppText style={[styles.label, active && styles.labelActive]}>{option.label}</AppText>
                {option.hint ? <AppText style={styles.hint}>{option.hint}</AppText> : null}
              </View>
              {active ? <Icon name="check" size="md" color={colors.accent} /> : null}
            </PressableScale>
          );
        })}
      </GlassCard>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: layout.cardPadding, paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassDivider },
    text: { flex: 1, minWidth: 0 },
    label: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    labelActive: { color: colors.accentOnTint },
    hint: { fontSize: FS.label, color: colors.textTertiary, marginTop: 2 },
  });
}
