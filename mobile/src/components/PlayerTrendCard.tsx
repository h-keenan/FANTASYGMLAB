import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { ratingChartPoints } from './RatingHistoryChart';
import SegmentedTabBar from './SegmentedTabBar';
import Delta from './Delta';
import TrendChart from './TrendChart';
import { useThemeMode } from '../context/ThemeModeContext';
import type { RatingHistoryPoint } from '../lib/api';
import { defaultRange, monthDay, rangeLabel, sliceByRange, TREND_RANGES, trendCaption, trendDelta, type TrendRange } from '../lib/playerPage';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The value trend: the player's 0-99 rating over the real stored daily snapshots (GET /v1/players/{id}/rating-history),
 * with 30 / 90 / 1Y ranges and the first-to-last delta. Never padded or estimated; a short history says how short it is.
 * Web twin: web-next/src/components/player/PlayerTrendCard.tsx.
 */
export default function PlayerTrendCard({
  points,
  status,
  firstDate,
  currentRating,
  name,
}: {
  points: readonly RatingHistoryPoint[];
  status: 'ok' | 'insufficient_history' | 'unavailable' | null | undefined;
  firstDate?: string | null;
  currentRating?: number | null;
  name: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [picked, setPicked] = useState<TrendRange | null>(null);
  const range = picked ?? defaultRange(points);
  const slice = useMemo(() => sliceByRange(points, range), [points, range]);
  const caption = trendCaption(points, range, status, firstDate);
  const delta = trendDelta(slice);
  const latest = currentRating ?? points[points.length - 1]?.rating ?? null;
  const lineColor = delta?.direction === 'up' ? colors.deltaUp : delta?.direction === 'down' ? colors.deltaDown : undefined;

  return (
    <GlassCard radius="lg" padding="lg" testID="player-trend">
      <View style={styles.head}>
        <View style={styles.headText}>
          <AppText style={styles.eyebrow}>VALUE TREND</AppText>
          {caption.headline && delta ? (
            <View testID="player-trend-delta" accessibilityLabel={caption.headline}>
              <Delta value={delta.delta} label={`over ${delta.spanDays} day${delta.spanDays === 1 ? '' : 's'}`} size={FS.title} />
            </View>
          ) : latest != null ? (
            <AppText style={styles.delta} testID="player-trend-current">
              Rating {latest}
            </AppText>
          ) : null}
        </View>
        {points.length >= 2 ? (
          <View style={styles.range}>
            <SegmentedTabBar
              options={TREND_RANGES.map((days) => ({ key: String(days), label: rangeLabel(days) }))}
              active={String(range)}
              onChange={(key) => setPicked(Number(key) as TrendRange)}
            />
          </View>
        ) : null}
      </View>
      {caption.chart ? (
        <TrendChart
          points={ratingChartPoints(slice)}
          name={`${name} rating`}
          unit="rating"
          xNoun="day"
          formatX={(day) => monthDay(new Date(day * 86_400_000).toISOString())}
          formatY={(v) => String(Math.round(v))}
          yPad={3}
          clamp={[0, 99]}
          height={150}
          lineColor={lineColor}
          testID="player-trend-chart"
        />
      ) : null}
      <AppText style={styles.note} testID="player-trend-note">
        {caption.note}
        {!caption.chart && latest != null && caption.headline == null && points.length === 1 ? ` Latest rating ${latest}.` : ''}
      </AppText>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
    headText: { gap: 2, flex: 1 },
    // The 30D / 90D / 1Y toggle sits in the header row, beside the headline, never over the plot.
    range: { width: 168 },
    eyebrow: { fontSize: FS.label, fontWeight: '700', letterSpacing: 1, color: colors.accent },
    delta: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    note: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
