import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { Icon } from './Icon';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import type { IconName } from '../lib/iconNames';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE menu (Apple dark look; twin of web-next's components/ui/Menu.tsx, same item shape). A trigger that opens a short list
 * of actions in the shared bottom Sheet (the phone idiom for a menu): a 20px-radius list, rows with an optional leading 20px icon and no
 * lines between them, at least 44 tall, and a destructive item last with one divider above it in the danger color.
 * Choosing an item closes the menu, then runs it. 2 to 7 actions on one object; anything with inputs is a Sheet of its own.
 */
export type MenuItem = { key: string; label: string; onSelect?: () => void; destructive?: boolean; /** A leading 20px glyph from the shared icon set; every menu item has one. Decorative (the label names the item). */ icon?: IconName; disabled?: boolean; /** The current choice in a single-choice menu (a filter): drawn with a check and announced as selected. */ selected?: boolean };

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
          {ordered.map((item, index) => (
            <React.Fragment key={item.key}>
              {/* One divider, above the first destructive item, and only when something calm comes before it. */}
              {item.destructive && index > 0 && !ordered[index - 1].destructive ? <View style={styles.divider} testID="menu-divider" /> : null}
              <PressableScale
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
                {item.icon ? (
                  <View style={item.disabled ? styles.disabled : undefined} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                    <Icon name={item.icon} size="md" color={item.destructive ? colors.danger : colors.textPrimary} />
                  </View>
                ) : null}
                <AppText style={[styles.label, item.destructive && styles.destructive, item.disabled && styles.disabled]}>{item.label}</AppText>
                {item.selected ? <Icon name="check" size="sm" color={colors.accent} /> : null}
              </PressableScale>
            </React.Fragment>
          ))}
        </View>
      </Sheet>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    list: { gap: 0, borderRadius: radii.lg, backgroundColor: colors.glassInset, overflow: 'hidden', paddingVertical: spacing.xs },
    row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md },
    divider: { height: StyleSheet.hairlineWidth * 2, marginVertical: spacing.xs, marginHorizontal: spacing.md, backgroundColor: colors.danger },
    label: { flex: 1, fontSize: FS.body, color: colors.textPrimary },
    destructive: { color: colors.danger, fontWeight: '600' },
    disabled: { opacity: 0.4 },
  });
}
