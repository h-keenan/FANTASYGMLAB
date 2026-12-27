import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { Icon } from './Icon';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * THE menu (Apple dark look; twin of web-next's components/ui/Menu.tsx, same item shape). A trigger that opens a short list
 * of actions in the shared bottom Sheet (the phone idiom for a menu): rows, a destructive item last in the danger color.
 * Choosing an item closes the menu, then runs it. 2 to 7 actions on one object; anything with inputs is a Sheet of its own.
 */
export type MenuItem = { key: string; label: string; onSelect?: () => void; destructive?: boolean; disabled?: boolean; /** The current choice in a single-choice menu (a filter): drawn with a check and announced as selected. */ selected?: boolean };

export default function Menu({ label, trigger, items, testID = 'menu' }: { label: string; trigger: ReactNode; items: readonly MenuItem[]; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const ordered = [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];
  return (
    <>
      <PressableScale onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} testID={testID} hitSlop={8}>
        {trigger}
      </PressableScale>
      <Sheet open={open} onClose={() => setOpen(false)} title={label} hideTitle size="sm">
        <View style={styles.list}>
          {ordered.map((item) => (
            <PressableScale
              key={item.key}
              disabled={item.disabled}
              onPress={() => {
                setOpen(false);
                item.onSelect?.();
              }}
              style={styles.row}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              accessibilityState={item.selected === undefined ? undefined : { selected: item.selected }}
            >
              <AppText style={[styles.label, item.destructive && styles.destructive, item.disabled && styles.disabled]}>{item.label}</AppText>
              {item.selected ? <Icon name="check" size="sm" color={colors.accent} /> : null}
            </PressableScale>
          ))}
        </View>
      </Sheet>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    list: { gap: 0 },
    row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: colors.glassDivider },
    label: { fontSize: FS.body, color: colors.textPrimary },
    destructive: { color: colors.danger, fontWeight: '600' },
    disabled: { opacity: 0.4 },
  });
}
