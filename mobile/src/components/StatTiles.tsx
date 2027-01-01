import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { TILE_NUMBER_SIZE, tileNumberSize } from '../lib/topicColors';
import { FS, fontWeights, layout, radii, spacing, type ThemeColors } from '../theme';

/**
 * THE stat tile and the row of them (docs/ui-patterns.md "One look"). A tile is a small nested tint (no outline): the 22pt bold number on top, then its
 * 13pt muted label (normal case, left aligned), then an optional one-line note. The number is always first and always starts at the same height, so when one label wraps to
 * two lines in a row the numbers still line up; every tile in a StatTiles row has the same width (flex 1) and the same height
 * (the row stretches them, never shorter than layout.tileMinHeight), and together they fill the row edge to edge.
 *
 * `StatTileFrame` is the bare container for tiles that carry more than three lines (MetricCard builds on it); `StatTile` is the
 * ordinary value / label / note tile. Both are 44pt targets when pressable.
 */

export function useTileStyles() {
  const { colors } = useThemeMode();
  return useMemo(() => createStyles(colors), [colors]);
}

export function StatTileFrame({
  children,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useTileStyles();
  if (onPress) {
    return (
      <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={[styles.frame, style]} testID={testID}>
        {children}
      </PressableScale>
    );
  }
  return (
    <View style={[styles.frame, style]} testID={testID} accessible={Boolean(accessibilityLabel)} accessibilityLabel={accessibilityLabel}>
      {children}
    </View>
  );
}

export function StatTile({
  value,
  label,
  note,
  color,
  noteColor,
  accessory,
  onPress,
  accessibilityLabel,
  testID,
}: {
  value: ReactNode;
  label: string;
  note?: string | null;
  /** Value colour (a tone: success for good, warning for caution; never red outside injuries). */
  color?: string;
  noteColor?: string;
  /** A small mark after the label (a help mark). */
  accessory?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const styles = useTileStyles();
  const valueText = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return (
    <StatTileFrame onPress={onPress} accessibilityLabel={accessibilityLabel ?? [valueText, label, note].filter(Boolean).join(', ')} testID={testID}>
      <View style={styles.valueSlot}>
        {typeof value === 'string' || typeof value === 'number' ? (
          <AppText style={[styles.value, { fontSize: tileNumberSize(String(value)) }, color ? { color } : null]} numberOfLines={1}>
            {value}
          </AppText>
        ) : (
          value
        )}
      </View>
      <View style={styles.labelRow}>
        <AppText style={styles.label}>{label}</AppText>
        {accessory}
      </View>
      {note ? <AppText style={[styles.note, noteColor ? { color: noteColor } : null]}>{note}</AppText> : null}
    </StatTileFrame>
  );
}

/** Equal-width tiles filling the row edge to edge. Children are StatTile / StatTileFrame (or MetricCard with no width of its own). */
export default function StatTiles({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const styles = useTileStyles();
  return (
    <View style={[styles.row, style]} testID={testID}>
      {React.Children.map(children, (child) => (child == null || child === false ? null : <View style={styles.cell}>{child}</View>))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    cell: { flex: 1, minWidth: 0 },
    frame: {
      flex: 1,
      minHeight: layout.tileMinHeight,
      backgroundColor: colors.glassInset,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      gap: 2,
      justifyContent: 'flex-start',
    },
    // Fixed heights, not minimums: every tile in a row puts its value, label and note on the same lines, whatever sits inside (a ring, a help mark, a wrapped label).
    valueSlot: { height: 30, justifyContent: 'center', alignItems: 'stretch', alignSelf: 'stretch' },
    value: { fontSize: TILE_NUMBER_SIZE, lineHeight: 28, fontWeight: fontWeights.bold, letterSpacing: -0.4, color: colors.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'left' },
    labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: 16 },
    label: { fontSize: FS.label, lineHeight: 16, color: colors.textTertiary },
    note: { fontSize: FS.caption, lineHeight: 16, fontWeight: fontWeights.semibold, color: colors.textTertiary },
  });
}
