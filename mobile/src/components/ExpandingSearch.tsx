import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';

import AppText from './AppText';
import Input from './Input';
import { useThemeMode } from '../context/ThemeModeContext';
import { KIT_MIN_TARGET } from '../lib/uiPrimitives';
import { layout, radii, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * THE search field of every player list (Module 8): a pill, 44pt tall, with a magnifier and, once there is text, a 44pt "Clear search"
 * button. `field` keeps it open in the row. Without `field` it is for a crowded control row: collapsed it is a 44pt search icon button
 * (so the row's tabs and Filters keep their room); tapped, it fills the row with the same pill and a Close button. `label` is the spoken
 * name, so a list that also matches NFL teams or schools says so there ("Search players or NFL teams") while the placeholder stays
 * "Search players". Web twin: web-next/src/components/ui/ExpandingSearch.tsx.
 */
export default function ExpandingSearch({
  value,
  onChange,
  open = true,
  onOpenChange,
  field = false,
  label = 'Search players',
  placeholder = 'Search players',
  autoFocus = false,
  testID,
}: {
  value: string;
  onChange: (next: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Always the open field, no icon state and no Close button. */
  field?: boolean;
  label?: string;
  placeholder?: string;
  /** Focus the field when it mounts. */
  autoFocus?: boolean;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const inputRef = useRef<TextInput>(null);
  const expanded = field || open;

  // A field that is closed by a tap of Close is removed, so the opening tap's focus is asked for on mount (the keyboard comes up).
  useEffect(() => {
    if (!expanded || !autoFocus) return;
    inputRef.current?.focus();
  }, [expanded, autoFocus]);

  if (!expanded) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onOpenChange?.(true)} style={styles.icon} testID="search-open">
        <Icon name="search" size="md" color={value ? colors.accent : colors.textSecondary} />
      </Pressable>
    );
  }
  return (
    <View style={styles.expanded} testID={testID}>
      <View style={styles.pill}>
        <Input
          ref={inputRef}
          autoFocus={autoFocus || !field}
          style={styles.field}
          placeholder={placeholder}
          value={value}
          onChangeText={onChange}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={label}
        />
        <View style={styles.glyph} pointerEvents="none">
          <Icon name="search" size="md" color={colors.textSecondary} />
        </View>
        {value ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            style={styles.clear}
          >
            <View style={styles.clearDisc}>
              <Icon name="close" size="sm" color={colors.textPrimary} />
            </View>
          </Pressable>
        ) : null}
      </View>
      {field ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close search"
          onPress={() => {
            onChange('');
            onOpenChange?.(false);
          }}
          style={styles.close}
        >
          <AppText style={styles.closeText}>Close</AppText>
        </Pressable>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    icon: { width: layout.roundButton, height: layout.roundButton, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput },
    expanded: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pill: { flex: 1, minWidth: 0, justifyContent: 'center' },
    field: { borderRadius: radii.pill, fontSize: FS.body, paddingLeft: KIT_MIN_TARGET, paddingRight: KIT_MIN_TARGET },
    glyph: { position: 'absolute', left: spacing.md, top: 0, bottom: 0, justifyContent: 'center' },
    clear: { position: 'absolute', right: 0, top: 0, bottom: 0, width: KIT_MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
    clearDisc: { width: spacing.xl, height: spacing.xl, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.glassInputBorder },
    close: { minHeight: KIT_MIN_TARGET, justifyContent: 'center', paddingHorizontal: spacing.sm },
    closeText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  });
}
