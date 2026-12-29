import React, { useMemo, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import type { CompactTone } from '../lib/compactModule';
import type { TabIconName } from '../lib/tabIcons';
import type { ThemeColors } from '../theme';

import { FS, radii, spacing } from '../theme';
/** Every expandable row on every page is at least this tall, so a stack of them has one rhythm. Web's is 58; the phone is denser on purpose (founder, 2026-12-29: about 60pt closed with the card padding). */
export const EXPAND_ROW_MIN_HEIGHT = 52;

export function expandToneColor(tone: CompactTone | undefined, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent': return colors.accent;
    case 'action': return colors.accent;
    case 'muted': return colors.textTertiary;
    default: return colors.textPrimary;
  }
}

/** The tinted rounded icon tile (web IconTile): a soft disc of the tone behind a real registry glyph (no emoji). */
export function IconTile({ icon, tone = 'accent', size = 32, children }: { icon?: TabIconName; tone?: CompactTone; size?: number; children?: ReactNode }) {
  const { colors } = useThemeMode();
  const color = expandToneColor(tone, colors);
  const hex = /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}29` : colors.glassInset;
  return (
    <View testID="expand-tile" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: hex }}>
      {children ?? (icon ? <TabIcon name={icon} color={color} size={Math.round(size * 0.52)} /> : null)}
    </View>
  );
}

/** The one value chip on the right of a row ("TE -13.7", "42%", "3/9"). */
export function ValueChip({ children, tone }: { children: ReactNode; tone?: CompactTone }) {
  const { colors } = useThemeMode();
  const color = tone ? expandToneColor(tone, colors) : colors.textPrimary;
  return (
    <View testID="expand-value" style={{ flexShrink: 0, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.glassInset }}>
      {typeof children === 'string' || typeof children === 'number' ? <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color }} numberOfLines={1}>{children}</AppText> : children}
    </View>
  );
}

/**
 * The inside of every expandable row (twin of web ui/ExpandHeader.tsx): icon tile, title, ONE truncated summary line,
 * ONE value chip, chevron. The caller owns the Pressable around it.
 */
export function ExpandHeaderFace({
  icon,
  iconNode,
  tone = 'accent',
  title,
  summary,
  value,
  valueTone,
  open,
  showChevron = true,
  leading,
  info,
}: {
  icon: TabIconName;
  iconNode?: ReactNode;
  tone?: CompactTone;
  title: ReactNode;
  summary?: ReactNode;
  value?: ReactNode;
  valueTone?: CompactTone;
  open: boolean;
  showChevron?: boolean;
  leading?: ReactNode;
  info?: ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <>
      {leading ?? <IconTile icon={icon} tone={tone}>{iconNode}</IconTile>}
      <View style={styles.text}>
        <View style={styles.titleRow}>
          {typeof title === 'string' ? <AppText style={styles.title} numberOfLines={1}>{title}</AppText> : title}
          {info}
        </View>
        {summary ? (typeof summary === 'string' ? <AppText style={styles.summary} numberOfLines={1} testID="compact-summary">{summary}</AppText> : <View testID="compact-summary">{summary}</View>) : null}
      </View>
      {value != null && value !== '' ? <ValueChip tone={valueTone}>{value}</ValueChip> : null}
      {showChevron ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textTertiary} /> : null}
    </>
  );
}

/** The expanded content's panel: a subtly tinted surface under the row, never another card. */
export function ExpandPanel({ children }: { children: ReactNode }) {
  const { colors } = useThemeMode();
  return <View testID="expand-panel" style={{ gap: spacing.sm, padding: spacing.sm + 2, borderRadius: radii.md, backgroundColor: colors.glassInset }}>{children}</View>;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    text: { flex: 1, minWidth: 0 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
    summary: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
