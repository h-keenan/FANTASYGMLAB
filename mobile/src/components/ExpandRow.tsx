import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { EXPAND_ROW_MIN_HEIGHT, ExpandPanel, IconTile, ValueChip } from './ExpandHeader';
import { Ionicons } from '@expo/vector-icons';
import type { CompactTone } from '../lib/compactModule';
import type { TabIconName } from '../lib/tabIcons';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE one-line expandable row (twin of web-next/src/components/ui/ExpandRow.tsx): a leading mark (usually a player
 * avatar), ONE short line, an optional trailing action and a chevron. Tapping the line opens `children` (the full reason /
 * detail) under it; the action works without opening. Rows sit in an `ExpandRowGroup` (one grouped surface with dividers,
 * never a card per row). Used by Today's "This week" overview rows.
 */
export function ExpandRow({
  icon,
  tone,
  value,
  valueTone,
  leading,
  title,
  caption,
  chips,
  action,
  children,
  testID,
  label,
  defaultOpen = false,
  onToggle,
}: {
  /** Tinted icon tile used as the leading mark when there is no `leading` (an avatar). */
  icon?: TabIconName;
  tone?: CompactTone;
  /** The ONE value chip before the chevron. */
  value?: ReactNode;
  valueTone?: CompactTone;
  leading?: ReactNode;
  title: string;
  /** A short line (string) or a node (Today's add -> drop pair). */
  caption?: ReactNode;
  /** Optional wrapping chip strip (status pills) under the line. */
  chips?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  testID?: string;
  label: string;
  defaultOpen?: boolean;
  /** Called with the new state when the row is tapped (analytics). */
  onToggle?: (open: boolean) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const hasBody = children != null && children !== false;
  const line = (
    <>
      {leading ?? (icon ? <IconTile icon={icon} tone={tone} /> : null)}
      <View style={styles.text}>
        <AppText style={styles.title}>{title}</AppText>
        {caption ? (typeof caption === 'string' ? <AppText style={styles.caption}>{caption}</AppText> : caption) : null}
        {chips ? <View style={styles.chips}>{chips}</View> : null}
      </View>
    </>
  );
  return (
    <View testID={testID}>
      <View style={styles.row}>
        {hasBody ? (
          <PressableScale accessibilityRole="button" haptic="select" accessibilityState={{ expanded: open }} accessibilityLabel={`${label}. ${open ? 'Hide' : 'Show'} details`} onPress={() => {
              onToggle?.(!open);
              setOpen((v) => !v);
            }} style={styles.toggle} testID={testID ? `${testID}-toggle` : undefined}>
            {line}
            {value != null && value !== '' ? <ValueChip tone={valueTone}>{value}</ValueChip> : null}
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textTertiary} />
          </PressableScale>
        ) : (
          <View style={styles.toggle}>{line}{value != null && value !== '' ? <ValueChip tone={valueTone}>{value}</ValueChip> : null}</View>
        )}
        {action}
      </View>
      {hasBody ? (
        <Collapse open={open}>
          <ExpandPanel>{children}</ExpandPanel>
        </Collapse>
      ) : null}
    </View>
  );
}

/** The grouped surface for a stack of ExpandRows: one card, hairline dividers between rows. */
export function ExpandRowGroup({ accent, children, testID }: { accent: string; children: ReactNode; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rows = React.Children.toArray(children);
  return (
    <View style={[styles.group, { borderLeftColor: accent }]} testID={testID}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 ? styles.divider : null}>
          {row}
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    group: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 3, backgroundColor: colors.surface, paddingHorizontal: spacing.md },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: EXPAND_ROW_MIN_HEIGHT },
    toggle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: EXPAND_ROW_MIN_HEIGHT },
    text: { flex: 1, minWidth: 0 },
    title: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: spacing.xs },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    chevron: { fontSize: FS.bodySm, color: colors.textTertiary },
    body: { gap: spacing.sm, paddingBottom: spacing.sm, paddingTop: spacing.xs },
  });
}

export default ExpandRow;
