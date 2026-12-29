import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';
import AppText from './AppText';

import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';

/**
 * One labeled categorical filter — a compact pill that opens a bottom sheet
 * of radio options, replacing the old "four full rows of always-expanded
 * pills" treatment Players/Waivers used to render. coridian_ (Discord,
 * screenshot of Players' Position/Age/Status/Availability rows): "these
 * filter pills need to be grouped and turn into drop down menus because
 * this is ridiculous and if they show up anywhere else it needs to be
 * changed this way as well."
 *
 * Structurally the same pill-button + Modal/backdrop/sheet language
 * EvaluationLensHeaderButton/GmStanceHeaderButton/LeagueSwitcherHeaderButton
 * already use for header pickers, promoted into one reusable, generically
 * typed component instead of a 4th screen-local reimplementation — any
 * player-list filter dimension (today's four; future ones) shares this one
 * control instead of drifting into its own pill row again.
 */
export default function FilterDropdownButton<T extends string>({
  label,
  options,
  value,
  onChange,
  allValue = 'ALL' as T,
  select = false,
  testID,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  /** The option value meaning "no filter applied" — rendered as the bare
   * label (no ": value" suffix) in the control's quiet/inactive state.
   * Defaults to the literal string 'ALL', which every existing filter
   * dimension on Players/Waivers already uses as its "no filter" option. */
  allValue?: T;
  /** A view/section select (PageControlRow): the button always reads the current value, in the quiet style; the label is the sheet title. */
  select?: boolean;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const isActive = !select && value !== allValue;

  return (
    <>
      <PressableScale
        style={[styles.button, isActive && styles.buttonActive]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        testID={testID}
        accessibilityLabel={select ? `${label}, ${value}` : `${label} filter${isActive ? `, ${value}` : ', all'}`}
      >
        <AppText style={[styles.buttonText, isActive && styles.buttonTextActive]} numberOfLines={1}>
          {select ? value : isActive ? `${label}: ${value}` : label}
        </AppText>
        <Icon name="chevron-down" size="sm" color={isActive ? colors.accentOnTint : colors.textTertiary} />
      </PressableScale>
      <SheetModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <SwipeDismissCard style={styles.sheet} onDismiss={() => setOpen(false)}>
            <AppText style={styles.title}>{label}</AppText>
            {options.map((option) => {
              const active = option === value;
              return (
                <PressableScale
                  key={option}
                  style={styles.optionRow}
                  onPress={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                >
                  <AppText style={[styles.optionText, active && styles.optionTextActive]}>{option}</AppText>
                  {active ? <Ionicons name="checkmark-circle" size={18} color={colors.accent} /> : null}
                </PressableScale>
              );
            })}
          </SwipeDismissCard>
        </Pressable>
      </SheetModal>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      // The shared control surface (same as a stat tile and a segmented track): never solid black.
      backgroundColor: colors.glassInset,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      paddingHorizontal: spacing.sm,
      minHeight: 44,
      flexShrink: 1,
    },
    buttonActive: { backgroundColor: colors.accentMuted, borderColor: colors.accent, borderWidth: 1.5 },
    buttonText: { fontSize: FS.label, fontWeight: '600', letterSpacing: -0.2, color: colors.textSecondary, flexShrink: 1 },
    buttonTextActive: { color: colors.accentOnTint, fontWeight: '700' },
    backdrop: {
      flex: 1,
      backgroundColor: scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.backgroundElevated,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    optionText: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
    optionTextActive: { color: colors.accent },
  });
}
