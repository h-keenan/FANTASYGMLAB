import React, { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { bentoHeight } from '../lib/todayBento';
import type { OverviewState } from '../lib/todayOverview';
import { radii, spacing, type ThemeColors } from '../theme';

const DOT_NAME: Record<OverviewState, string> = { ok: 'Handled', act: 'Needs action', muted: 'Unavailable' };

/** The tile's status dot: green = handled, amber = act, grey = unavailable. Never red. */
export function StatusDot({ state }: { state: OverviewState }) {
  const { colors } = useThemeMode();
  const color = state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary;
  return <View accessibilityRole="image" accessibilityLabel={DOT_NAME[state]} testID="overview-state" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

/**
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with an uppercase kicker, a status
 * dot and free content. Height is fixed per span (`lib/todayBento.ts`), the same numbers the loading skeleton uses, so nothing
 * jumps. With `onToggle` the whole tile is the tap target; buttons inside the content keep their own press. Web twin:
 * components/ui/Tile.tsx.
 */
export default function Tile({
  kicker,
  state,
  span = 1,
  children,
  onToggle,
  expanded,
  label,
  testID,
  trailing,
  loading = false,
  style,
}: {
  kicker: string;
  state?: OverviewState;
  span?: 1 | 2;
  children?: ReactNode;
  onToggle?: () => void;
  expanded?: boolean;
  /** Accessible name for the toggle. */
  label?: string;
  testID?: string;
  /** A small node left of the status dot (a bid / value chip). */
  trailing?: ReactNode;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const body = (
    <>
      <View style={styles.head}>
        <AppText style={styles.kicker} numberOfLines={1}>
          {kicker.toUpperCase()}
        </AppText>
        <View style={styles.headEnd}>
          {trailing}
          {state ? <StatusDot state={state} /> : null}
        </View>
      </View>
      <View style={styles.content}>{children}</View>
    </>
  );
  const box = [styles.tile, { height: bentoHeight(span), width: span === 2 ? '100%' : '48.5%' }, style] as StyleProp<ViewStyle>;
  if (!onToggle || loading) {
    return (
      <View style={box} testID={testID} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'}>
        {body}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? kicker} accessibilityState={{ expanded }} onPress={onToggle} style={box} testID={testID}>
      {body}
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    tile: { backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: 14, gap: spacing.sm, overflow: 'hidden' },
    head: { flexDirection: 'row', alignItems: 'center', height: 20, flexShrink: 0, justifyContent: 'space-between', gap: spacing.sm },
    headEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    kicker: { flexShrink: 1, fontSize: 12, fontWeight: '800', letterSpacing: 0.9, color: colors.textTertiary },
    content: { flex: 1, minHeight: 0, gap: 6, justifyContent: 'flex-start' },
  });
}
