import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE grouped settings list (Apple dark look; twin of web-next's components/ui/GroupedList.tsx, same props). One solid
 * rounded card of rows: a label on the left; on the right a value, a chevron (tappable rows) or a control such as a
 * Toggle. A destructive row (Delete account, Sign out) is always shown last, centred, in the danger colour: items are
 * sorted so a caller cannot put one in the middle. An optional title sits above the card in normal case, a footnote below.
 */
export type GroupedListItem = {
  key: string;
  label: string;
  /** Right-aligned value ("Night", "$9"). */
  value?: string;
  /** A switch or other control on the right. A row with a control is not tappable itself. */
  control?: ReactNode;
  onPress?: () => void;
  /** Chevron on the right. Default: true for a tappable row with no control. */
  chevron?: boolean;
  /** Red, centred and moved to the bottom of the list. Use only for deleting or signing out. */
  destructive?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

export function orderGroupedItems(items: readonly GroupedListItem[]): GroupedListItem[] {
  return [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];
}

export default function GroupedList({ title, footnote, items, testID = 'grouped-list' }: { title?: string; footnote?: string; items: readonly GroupedListItem[]; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rows = orderGroupedItems(items);
  return (
    <View style={styles.wrap} testID={testID}>
      {title ? (
        <AppText style={styles.title} accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      <View style={styles.card}>
        {rows.map((item, i) => {
          const tappable = Boolean(item.onPress && !item.control);
          const showChevron = item.chevron ?? (tappable && !item.destructive);
          const last = i === rows.length - 1;
          const body = (
            <>
              <AppText style={[styles.label, item.destructive && styles.destructive]}>{item.label}</AppText>
              {item.value ? <AppText style={styles.value}>{item.value}</AppText> : null}
              {item.control ? <View>{item.control}</View> : null}
              {showChevron ? <Icon name="chevron-right" size="sm" color={colors.textTertiary} /> : null}
            </>
          );
          const rowStyle = [styles.row, item.destructive && styles.rowDestructive, !last && styles.divider];
          if (tappable) {
            return (
              <PressableScale key={item.key} onPress={item.onPress} style={rowStyle} accessibilityRole="button" accessibilityLabel={item.accessibilityLabel ?? item.label} testID={item.testID}>
                {body}
              </PressableScale>
            );
          }
          return (
            <View key={item.key} style={rowStyle} testID={item.testID}>
              {body}
            </View>
          );
        })}
      </View>
      {footnote ? <AppText style={styles.footnote}>{footnote}</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.sm },
    title: { marginHorizontal: spacing.lg, fontSize: FS.titleSm, fontWeight: '700', color: colors.textSecondary },
    card: { backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.glassBorder, overflow: 'hidden' },
    row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    rowDestructive: { justifyContent: 'center' },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: colors.glassDivider },
    label: { flex: 1, fontSize: FS.body, color: colors.textPrimary },
    destructive: { flex: 0, color: colors.danger, fontWeight: '600', textAlign: 'center' },
    value: { fontSize: FS.body, color: colors.textSecondary, textAlign: 'right' },
    footnote: { marginHorizontal: spacing.lg, fontSize: FS.label, color: colors.textTertiary },
  });
}
