import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { Ionicons } from '@expo/vector-icons';

import { BENTO_QUIET_WIDE_MIN_HEIGHT, bentoMinHeight, type BentoMode } from '../lib/todayBento';
import type { OverviewState } from '../lib/todayOverview';
import { glueFacts } from '../lib/textGlue';
import type { CategoryKey } from '../lib/colorMeaning';
import { TILE_RADIUS, TILE_SIZE, TILE_TINT, alphaHex } from '../lib/topicColors';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/** A status row is at least this tall (web TILE_ROW_MIN_HEIGHT): the 36 icon tile, a 17 title and a 14 line with room to breathe. */
export const TILE_ROW_MIN_HEIGHT = BENTO_QUIET_WIDE_MIN_HEIGHT;

const DOT_NAME: Record<OverviewState, string> = { ok: 'Handled', act: 'Needs action', muted: 'Unavailable' };

const CATEGORY_ICON: Record<CategoryKey, React.ComponentProps<typeof Ionicons>['name']> = {
  lineup: 'clipboard-outline',
  waivers: 'person-add-outline',
  trades: 'swap-horizontal-outline',
  news: 'newspaper-outline',
  playoffs: 'trophy-outline',
  nextWeek: 'calendar-outline',
};

/** Category -> its tint (colour with meaning: the module icon tile + header dot ONLY, never status). */
export function categoryColor(category: CategoryKey, colors: ThemeColors): string {
  switch (category) {
    case 'lineup': return colors.catLineup;
    case 'waivers': return colors.catWaivers;
    case 'trades': return colors.catTrades;
    case 'news': return colors.catNews;
    case 'playoffs': return colors.catPlayoffs;
    default: return colors.catNextWeek;
  }
}

/** The category icon tile (module 5: 36, radius 11, tinted fill, no outline). Decorative: the title names the module. */
export function CategoryTile({ category }: { category: CategoryKey }) {
  const { colors } = useThemeMode();
  const k = categoryColor(category, colors);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" testID="tile-category-icon" style={{ width: TILE_SIZE, height: TILE_SIZE, borderRadius: TILE_RADIUS, alignItems: 'center', justifyContent: 'center', backgroundColor: `${k}${alphaHex(TILE_TINT)}` }}>
      <Ionicons name={CATEGORY_ICON[category]} size={20} color={k} />
    </View>
  );
}

/**
 * The tile's header dot. With a `category` it is not drawn (screen-reader name only: the module's tint lives on the icon tile and the
 * status on its chip); without one it keeps the status colours: green = handled, amber = act, grey = unavailable. Never red.
 */
export function StatusDot({ state, category }: { state: OverviewState; category?: CategoryKey }) {
  const { colors } = useThemeMode();
  const color = state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary;
  // A categorised tile carries its status in ONE place (its chip / figure), never also as a coloured dot: the dot stays only as the screen-reader name.
  if (category) return <View accessibilityRole="image" accessibilityLabel={DOT_NAME[state]} testID="overview-state" style={{ width: 1, height: 1, opacity: 0, position: 'absolute' }} />;
  return <View accessibilityRole="image" accessibilityLabel={DOT_NAME[state]} testID="overview-state" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

/** The quiet tile's status icon: a check (handled) or an info mark (unavailable / neutral). Decorative; the dot carries the name. */
function QuietIcon({ state }: { state?: OverviewState }) {
  const { colors } = useThemeMode();
  const color = state === 'ok' ? colors.success : state === 'act' ? colors.warning : colors.textTertiary;
  return <Ionicons name={state === 'ok' ? 'checkmark-circle-outline' : 'information-circle-outline'} size={20} color={color} testID="tile-quiet-icon" accessibilityElementsHidden importantForAccessibility="no" />;
}

/**
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with a kicker, a status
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
  category,
  info,
  grouped = false,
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
  /** The module's category tint (icon tile + header dot only). */
  category?: CategoryKey;
  /** The tile's beginner-only "?" (InfoMark), inline right after the kicker. */
  info?: ReactNode;
  /** One row of the Today status card: drawn as a plain row (no surface of its own) inside the parent glass card. Wide quiet tiles only. */
  grouped?: boolean;
}) {
  const mode: BentoMode = loading ? 'loading' : quiet ? 'quiet' : 'full';
  const wideQuiet = mode === 'quiet' && span === 2;
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors, category), [colors, category]);
  const body = wideQuiet ? (
    <View style={styles.rowWrap}>
      {category ? <CategoryTile category={category} /> : <QuietIcon state={state} />}
      <View style={styles.rowText}>
        <View style={styles.rowTitleLine}>
          <AppText style={styles.rowTitle}>{kicker}</AppText>
          {info}
        </View>
        <AppText style={styles.rowLine} testID="overview-status">
          {summary ? glueFacts(summary) : summary}
        </AppText>
      </View>
      <View style={styles.headEnd}>
        {trailing}
        {state ? <StatusDot state={state} category={category} /> : null}
      </View>
    </View>
  ) : (
    <>
      <View style={styles.head}>
        <View style={styles.kickerWrap}>
          {category ? <CategoryTile category={category} /> : null}
          <AppText style={styles.kicker}>
            {kicker}
          </AppText>
          {info}
        </View>
        <View style={styles.headEnd}>
          {trailing}
          {state ? <StatusDot state={state} category={category} /> : null}
        </View>
      </View>
      {mode === 'quiet' ? (
        <View style={styles.quietBody}>
          <QuietIcon state={state} />
          <AppText style={styles.quietText} testID="overview-status">
            {summary ? glueFacts(summary) : summary}
          </AppText>
        </View>
      ) : (
        <View style={[styles.content, span === 2 && styles.contentWide]}>{children}</View>
      )}
    </>
  );
  const minHeight = bentoMinHeight(span, mode);
  const box = [styles.tile, wideQuiet && (grouped ? styles.tileRow : styles.tileLine), { minHeight, width: span === 2 ? '100%' : '48.5%' }, style] as StyleProp<ViewStyle>;
  if (!onToggle || loading) {
    return (
      <View style={box} testID={testID} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label ?? kicker} accessibilityState={{ expanded }} onPress={onToggle} style={box} testID={testID}>
      {body}
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors, category?: CategoryKey) {
  return StyleSheet.create({
    tile: { backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: spacing.md, gap: spacing.sm },
    tileRow: { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: TILE_ROW_MIN_HEIGHT, justifyContent: 'center' },
    rowWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rowText: { flex: 1, minWidth: 0 },
    rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    rowTitle: { flexShrink: 1, fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
    rowLine: { fontSize: FS.bodySm, color: colors.textSecondary },
    tileLine: { paddingVertical: spacing.sm, justifyContent: 'center' },
    quietBody: { flexGrow: 1, flexShrink: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    quietText: { fontSize: FS.bodySm, fontWeight: '700', textAlign: 'center', color: colors.textSecondary },
    quietLine: { flex: 1, minWidth: 0, fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    head: { flexDirection: 'row', alignItems: 'center', minHeight: category ? TILE_SIZE : 20, flexShrink: 0, justifyContent: 'space-between', gap: spacing.sm },
    kickerWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, minWidth: 0 },
    headEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    kicker: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    contentWide: { justifyContent: 'center' },
    content: { flexGrow: 1, flexShrink: 0, gap: spacing.sm, justifyContent: 'flex-start' },
  });
}
