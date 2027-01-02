import React, { useEffect, useMemo, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import AppText from './AppText';
import Icon from './Icon';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import type { CompactTone } from '../lib/compactModule';
import { EASE, MOTION_MS } from '../lib/motion';
import { topicColor } from '../lib/destinationAccent';
import type { TabIconName } from '../lib/tabIcons';
import { TILE_GLYPH, TILE_RADIUS, TILE_SIZE, TILE_TINT, TILE_TINT_NEUTRAL, alphaHex, topicForIcon, type Topic } from '../lib/topicColors';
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

/**
 * THE icon tile frame (web IconTileFrame, docs/ui-patterns.md "Topic colours"): a rounded square of the shared size, filled with the
 * shared tint of `color`, 36 with radius 11 and no outline. IconTile, the More rows and the Sim setup chip all draw through it.
 * `neutral` is the grey tone, which keeps a softer tint so its glyph still reaches 3:1.
 */
export function IconTileFrame({ color, size = TILE_SIZE, neutral = false, testID = 'expand-tile', children }: { color: string; size?: number; neutral?: boolean; testID?: string; children?: ReactNode }) {
  const { colors } = useThemeMode();
  const hex = /^#[0-9a-fA-F]{6}$/.test(color);
  return (
    <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: TILE_RADIUS, alignItems: 'center', justifyContent: 'center', backgroundColor: hex ? `${color}${alphaHex(neutral ? TILE_TINT_NEUTRAL : TILE_TINT)}` : colors.glassInset }}>
      {children}
    </View>
  );
}

/** The tinted rounded icon tile (web IconTile): the shared frame around a real registry glyph (no emoji). */
export function IconTile({ icon, tone, topic, size = TILE_SIZE, children }: { icon?: TabIconName; /** A state colour; wins over the topic so a warning or success glyph keeps its meaning. */ tone?: CompactTone; /** The page topic (lib/topicColors.ts) that sets the glyph colour. Left out, a registry glyph with a topic of its own wears that one. */ topic?: Topic; size?: number; children?: ReactNode }) {
  const { colors } = useThemeMode();
  const color = tone ? expandToneColor(tone, colors) : topicColor(colors, topic ?? topicForIcon(icon) ?? 'today');
  return (
    <IconTileFrame color={color} size={size} neutral={tone === 'muted'}>
      {children ?? (icon ? <TabIcon name={icon} color={color} size={size === TILE_SIZE ? TILE_GLYPH : Math.round((size * 0.625) / 4) * 4} /> : null)}
    </IconTileFrame>
  );
}

/** The one value chip on the right of a row ("TE -13.7", "42%", "3/9"). `wrap` is for words (a rule's value): the chip shares the line and the text wraps instead of being cut off. */
export function ValueChip({ children, tone, wrap = false }: { children: ReactNode; tone?: CompactTone; wrap?: boolean }) {
  const { colors } = useThemeMode();
  const color = tone ? expandToneColor(tone, colors) : colors.textPrimary;
  return (
    <View testID="expand-value" style={wrap ? { flexShrink: 1, maxWidth: '55%', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.md, backgroundColor: colors.glassInset } : { flexShrink: 0, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.glassInset }}>
      {typeof children === 'string' || typeof children === 'number' ? <AppText style={{ fontSize: FS.bodySm, fontWeight: '700', color, textAlign: wrap ? 'right' : 'left' }} numberOfLines={wrap ? undefined : 1}>{children}</AppText> : children}
    </View>
  );
}

/**
 * The inside of every expandable row (twin of web ui/ExpandHeader.tsx): icon tile, title, ONE summary (wraps, never an ellipsis),
 * ONE value chip, chevron. The caller owns the Pressable around it.
 */
export function ExpandHeaderFace({
  icon,
  iconNode,
  tone,
  topic,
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
  /** The page topic that colours the tile glyph (see IconTile). */
  topic?: Topic;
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
      {leading ?? <IconTile icon={icon} tone={tone} topic={topic}>{iconNode}</IconTile>}
      <View style={styles.text}>
        <View style={styles.titleRow}>
          {typeof title === 'string' ? <AppText style={styles.title}>{title}</AppText> : title}
          {info}
        </View>
        {summary ? (typeof summary === 'string' ? <AppText style={styles.summary} testID="compact-summary">{summary}</AppText> : <View testID="compact-summary">{summary}</View>) : null}
      </View>
      {value != null && value !== '' ? <ValueChip tone={valueTone}>{value}</ValueChip> : null}
      {showChevron ? <ExpandChevron open={open} /> : null}
    </>
  );
}

/** The expanded content's panel: a subtly tinted surface under the row, never another card. */
export function ExpandPanel({ tone = 'accent', children }: { tone?: CompactTone; children: ReactNode }) {
  const { colors } = useThemeMode();
  const color = expandToneColor(tone, colors);
  const fill = /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}0D` : colors.glassInset;
  // Under 360pt the panel gives up side padding (web: px-2 under 360px) so what is inside, a lineup row above all, has the room.
  const narrow = useWindowDimensions().width < 360;
  return <View testID="expand-panel" style={{ gap: spacing.md, padding: spacing.md, paddingHorizontal: narrow ? spacing.sm : spacing.md, borderRadius: radii.md, backgroundColor: fill }}>{children}</View>;
}

/** The chevron's width (Icon "sm"), kept free by rows that do not open. */
export const EXPAND_CHEVRON_WIDTH = 16;

/** The row's chevron: it turns as the row opens (web's ExpandChevron), at once under Reduce Motion. */
export function ExpandChevron({ open }: { open: boolean }) {
  const { colors } = useThemeMode();
  const reduced = useReducedMotion();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = withTiming(open ? 1 : 0, { duration: reduced ? 0 : MOTION_MS.fast, easing: Easing.bezier(...EASE.out) });
  }, [open, reduced, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  return (
    <Animated.View style={style}>
      <Icon name="chevron-down" size="sm" color={colors.textTertiary} />
    </Animated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    text: { flex: 1, minWidth: 0 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
    summary: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
