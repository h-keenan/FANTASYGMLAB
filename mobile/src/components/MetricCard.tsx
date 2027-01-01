import React, { useMemo, type ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';
import { topicColor } from '../lib/destinationAccent';
import type { Topic } from '../lib/topicColors';

import AppText from './AppText';
import PercentileBar from './PercentileBar';
import { useThemeMode } from '../context/ThemeModeContext';
import { percentileColor, percentileLabel, percentileTrendIcon } from '../lib/percentile';
import { layout, radii, spacing, type ThemeColors, FS } from '../theme';
import Money from './Money';
import TickNumber from './TickNumber';
import { formatMoney } from '../lib/money';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Compact 2-column stat card for the Stats tab's analytic groups (Fantasy
 * Scoring / Production / Receiving / Efficiency) — coridian_'s concept-sheet
 * replacement for the old equal-weight StatCell grid. Same real
 * label/value/percentile every StatCell already rendered, just denser and
 * with a percentile bar instead of relying on the caret+text alone to carry
 * "how good is this". Renders fine with no percentile (just label + value)
 * — that plain mode is also what Dashboard's League Snapshot uses for
 * rank/count metrics (record, power rank, injury count) that have no
 * percentile framing at all.
 */
export default function MetricCard({
  label,
  icon,
  iconColor,
  topic,
  value,
  percentile,
  valueColor,
  note,
  periodLabel,
  fill,
  onPress,
  centered = false,
  dense = false,
  labelAccessory,
  amount,
  style,
}: {
  label: string;
  /** Small glyph in front of the label (e.g. a trophy for Roster Power, a star for
   * Franchise) — coridian_'s ask for the Roster Analysis tiles to "pop"
   * instead of reading as plain text. Same leading-icon-before-title
   * pattern AnalyticsSection's header already uses, just scoped to one
   * tile's label instead of a whole card header. Optional so every other
   * MetricCard caller (Dashboard snapshot, PlayerDetail stat grids, etc.)
   * keeps its plain text-only label unchanged. */
  icon?: IoniconName;
  /** Tint for the icon (a semantic theme color, as web's per-metric snapshot glyphs); defaults to the accent. */
  iconColor?: string;
  /** The page topic (lib/topicColors.ts) that colours the icon; an explicit `iconColor` (a state) wins. */
  topic?: Topic;
  value: string | number | null;
  /** Dollar amount that counts to its new value (TickNumber: tween cap + reduced motion) instead of showing `value` as text. Undefined keeps the plain `value` text. */
  amount?: number | null;
  percentile?: number | null;
  /** Overrides the value text color — for emphasizing an especially
   * important or abnormal reading (e.g. a non-zero injury count in
   * `colors.danger`) without a one-off card style just for that metric. */
  valueColor?: string;
  /** Short qualitative caption shown under the value (e.g. "Prime",
   * "Aging") for a metric that has no percentile to render — omitted
   * whenever `percentile` produces a pctl row, so a tile never shows two
   * competing caption lines. Added for My Team's Roster Age tile, which
   * has a semantic age bucket but no rank-derived percentile. */
  note?: string | null;
  /** Tiny always-visible tag (e.g. "SEASON TOTAL", "PER GAME") next to the
   * label, for metrics that could otherwise be misread as the wrong kind of
   * number sitting right next to a sibling tile — coridian_'s Fantasy
   * Output ask: "PPR 48.3" next to "PPR PPG 16.1" doesn't say which one is
   * cumulative. Unlike `note`, this renders alongside the percentile row
   * rather than being replaced by it, since the whole point is it must
   * stay visible even when a percentile is present. */
  periodLabel?: string | null;
  /** 0..1 relative standing (rank position, win share): a thin meter under the
   * value, green / amber / red like the percentile ramp. Omit for a tile with
   * no honest relative scale. Mirrors web SnapshotTile `fill`. */
  fill?: number | null;
  /** Makes the whole tile tappable (e.g. Dashboard's Roster Power/Franchise rank
   * tiles, which drill into the Teams screen) while leaving every other
   * caller — anything that omits this — a plain, non-interactive View. */
  onPress?: () => void;
  /** Equal-column strip form (DashboardStatRow): label + value centered, and the
   * value shrinks to fit instead of touching the tile edge ("36,414" in a 4-up
   * row at phone width). Off by default so every other caller is unchanged. */
  centered?: boolean;
  /** Half-height strip tile (GM Plan overview; web SnapshotTile `dense`): tight label over a one-line value with its note inline. */
  dense?: boolean;
  /** Inline after the label (e.g. the "?" explainer chip): it takes its own space in the label row, so a
   * long label truncates instead of being covered by a corner badge (coridian_ 2026-11-16: "question marks
   * look bad and clip"). */
  labelAccessory?: ReactNode;
  /** Overrides the tile's own sizing (e.g. a fixed one-third `flexBasis`
   * for a caller that always renders exactly three tiles in one compact
   * row) without touching the default `minWidth: '46%'` two-up layout every
   * other caller relies on. Merged after the base card style. */
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const display = value === null || value === undefined || value === '' ? '—' : value;
  const pctl = percentileLabel(percentile);
  const trendIcon = percentileTrendIcon(percentile);
  if (dense) {
    const denseBody = (
      <>
        <View style={styles.denseLabelRow}>
          {icon ? <Ionicons name={icon} size={11} color={iconColor ?? (topic ? topicColor(colors, topic) : colors.accent)} style={styles.labelIcon} accessibilityElementsHidden importantForAccessibility="no" /> : null}
          <AppText style={styles.denseLabel} numberOfLines={2}>
            {label}
          </AppText>
        </View>
        <View style={styles.denseValueRow}>
          <AppText style={[styles.denseValue, valueColor ? { color: valueColor } : null]} numberOfLines={1}>
            <Money>{typeof display === 'string' ? display : String(display)}</Money>
          </AppText>
          {note ? (
            <AppText style={styles.denseNote} numberOfLines={1}>
              {note}
            </AppText>
          ) : null}
        </View>
      </>
    );
    return onPress ? (
      <PressableScale style={[styles.card, styles.denseCard, style]} onPress={onPress}>
        {denseBody}
      </PressableScale>
    ) : (
      <View style={[styles.card, styles.denseCard, style]}>{denseBody}</View>
    );
  }
  const content = (
    <>
      <AppText
        style={[styles.value, centered && styles.valueCentered, valueColor ? { color: valueColor } : null]}
        numberOfLines={1}
      >
        {amount !== undefined ? (
          <TickNumber value={amount} format={(n) => formatMoney(Math.round(n))} style={{ color: colors.money }} testID="metric-amount-tick" />
        ) : typeof display === 'string' ? (
          <Money>{display}</Money>
        ) : (
          display
        )}
      </AppText>
      <View style={[styles.labelRow, centered && styles.labelRowCentered]}>
        <View style={[styles.labelTextRow, centered && styles.centeredText]}>
          {icon ? <Ionicons name={icon} size={11} color={iconColor ?? (topic ? topicColor(colors, topic) : colors.accent)} style={styles.labelIcon} accessibilityElementsHidden importantForAccessibility="no" /> : null}
          <AppText style={[styles.label, centered && styles.centeredText]} numberOfLines={2}>
            {label}
          </AppText>
          {labelAccessory ? <View style={styles.labelAccessory}>{labelAccessory}</View> : null}
        </View>
        {/* Same chevron-forward + textTertiary affordance InsightRow/
         * AwardsStrip/WaiverRecommendationCard already use to mark a row as
         * tappable — reused here rather than inventing a card-specific
         * tappability indicator, so every MetricCard with an `onPress`
         * (Dashboard's Roster Power/Franchise tiles included) now signals it the
         * same way the rest of the app does. */}
        {periodLabel ? (
          <View style={styles.periodTag}>
            <AppText style={styles.periodTagText} numberOfLines={1}>
              {periodLabel}
            </AppText>
          </View>
        ) : onPress ? (
          <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
        ) : null}
      </View>
      {pctl && trendIcon ? (
        <View style={styles.pctlRow}>
          <Ionicons name={trendIcon} size={11} color={percentileColor(percentile, colors)} />
          <AppText style={[styles.pctlText, { color: percentileColor(percentile, colors) }]} numberOfLines={1}>
            {pctl}
          </AppText>
        </View>
      ) : note ? (
        <AppText style={[styles.noteText, { color: valueColor ?? colors.textTertiary }]} numberOfLines={1}>
          <Money>{note}</Money>
        </AppText>
      ) : null}
      <PercentileBar percentile={percentile} />
      {fill != null && Number.isFinite(fill) && percentile == null ? <PercentileBar percentile={fill * 100} /> : null}
    </>
  );
  if (onPress) {
    return (
      <PressableScale style={[styles.card, style]} onPress={onPress}>
        {content}
      </PressableScale>
    );
  }
  return <View style={[styles.card, style]}>{content}</View>;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // The one tile surface (StatTiles.tsx): same fill, rim, radius and padding as every other stat tile.
    card: {
      minWidth: '46%',
      flexGrow: 1,
      minHeight: layout.tileMinHeight,
      backgroundColor: colors.glassInset,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.xs,
      marginTop: 2,
    },
    denseCard: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs, paddingVertical: spacing.xs, gap: 2 },
    denseLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3, maxWidth: '100%' },
    denseLabel: { flexShrink: 1, textAlign: 'center', fontSize: FS.caption, color: colors.textTertiary },
    denseValueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'center', gap: 4, maxWidth: '100%' },
    denseValue: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    denseNote: { fontSize: FS.caption, color: colors.textTertiary },
    labelRowCentered: { justifyContent: 'center' },
    centeredText: { textAlign: 'center', justifyContent: 'center' },
    valueCentered: { textAlign: 'center', fontVariant: ['tabular-nums'] },
    labelTextRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    labelIcon: { marginRight: spacing.xs },
    labelAccessory: { marginLeft: spacing.xs, flexShrink: 0 },
    label: {
      flexShrink: 1,
      fontSize: FS.caption,
      color: colors.textSecondary,
      letterSpacing: 0.3,
    },
    value: { fontSize: FS.headline, lineHeight: 30, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    pctlRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: spacing.xs },
    pctlText: { fontSize: FS.caption, fontWeight: '600', letterSpacing: 0.2 },
    noteText: { fontSize: FS.caption, fontWeight: '600', letterSpacing: 0.2, marginTop: spacing.xs },
    // Neutral pill, deliberately quieter than the percentile/position
    // badges — it's disambiguating metadata ("is this a season total or a
    // per-game rate"), not a judgment on the number, so it borrows
    // `textTertiary` rather than any semantic color.
    periodTag: {
      borderRadius: radii.pill,
      backgroundColor: `${colors.textTertiary}26`,
      paddingHorizontal: spacing.xs,
      paddingVertical: 1,
    },
    periodTagText: {
      fontSize: FS.caption,
      fontWeight: '700',
      letterSpacing: 0.3,
      color: colors.textTertiary,
    },
  });
}
