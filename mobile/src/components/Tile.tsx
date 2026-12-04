import React, { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { Ionicons } from '@expo/vector-icons';

import { bentoHeight, bentoMinHeight, type BentoMode } from '../lib/todayBento';
import type { OverviewState } from '../lib/todayOverview';
import { radii, spacing, type ThemeColors, FS } from '../theme';

const DOT_NAME: Record<OverviewState, string> = { ok: 'Handled', act: 'Needs action', muted: 'Unavailable' };

/** The tile's status dot: green = handled, amber = act, grey = unavailable. Never red. */
export function StatusDot({ state }: { state: OverviewState }) {
  const { colors } = useThemeMode();
  const color = state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary;
  return <View accessibilityRole="image" accessibilityLabel={DOT_NAME[state]} testID="overview-state" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

/** The quiet tile's status icon: a check (handled) or an info mark (unavailable / neutral). Decorative; the dot carries the name. */
function QuietIcon({ state }: { state?: OverviewState }) {
  const { colors } = useThemeMode();
  const color = state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary;
  return <Ionicons name={state === 'ok' ? 'checkmark-circle-outline' : 'information-circle-outline'} size={20} color={color} testID="tile-quiet-icon" accessibilityElementsHidden importantForAccessibility="no" />;
}

/**
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with an uppercase kicker, a status
 * dot and free content. Height follows the tile's mode (`lib/todayBento.ts`): fixed per span with content, compact when `quiet` (`summary`
 * centred with a status icon; a wide one is a single line), full while `loading` (the skeleton). With `onToggle` the whole tile is the tap target; buttons inside the content keep their own press. Web twin:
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
  quiet = false,
  summary,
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
  /** Nothing to draw: render `summary` compactly instead of `children`. */
  quiet?: boolean;
  summary?: string;
}) {
  const mode: BentoMode = loading ? 'loading' : quiet ? 'quiet' : 'full';
  const wideQuiet = mode === 'quiet' && span === 2;
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const body = wideQuiet ? (
    <View style={styles.head}>
      <QuietIcon state={state} />
      <AppText style={[styles.kicker, { flexShrink: 0 }]} numberOfLines={1}>
        {kicker.toUpperCase()}
      </AppText>
      <AppText style={styles.quietLine} numberOfLines={1} testID="overview-status">
        {summary}
      </AppText>
      <View style={styles.headEnd}>
        {trailing}
        {state ? <StatusDot state={state} /> : null}
      </View>
    </View>
  ) : (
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
      {mode === 'quiet' ? (
        <View style={styles.quietBody}>
          <QuietIcon state={state} />
          <AppText style={styles.quietText} numberOfLines={2} testID="overview-status">
            {summary}
          </AppText>
        </View>
      ) : (
        <View style={[styles.content, span === 2 && styles.contentWide]}>{children}</View>
      )}
    </>
  );
  const height = bentoHeight(span, mode) ?? undefined;
  const minHeight = bentoMinHeight(span, mode) ?? undefined;
  const box = [styles.tile, wideQuiet && styles.tileLine, { height, minHeight, width: span === 2 ? '100%' : '48.5%' }, style] as StyleProp<ViewStyle>;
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
    tileLine: { paddingVertical: 0, justifyContent: 'center' },
    quietBody: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
    quietText: { fontSize: FS.bodySm, fontWeight: '700', textAlign: 'center', color: colors.textSecondary },
    quietLine: { flex: 1, minWidth: 0, fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    head: { flexDirection: 'row', alignItems: 'center', height: 20, flexShrink: 0, justifyContent: 'space-between', gap: spacing.sm },
    headEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    kicker: { flexShrink: 1, fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.9, color: colors.textTertiary },
    contentWide: { justifyContent: 'center' },
    content: { flex: 1, minHeight: 0, gap: 6, justifyContent: 'flex-start' },
  });
}
