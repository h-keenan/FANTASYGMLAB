import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import AccentCard from './AccentCard';
import { ratingChartPoints, resetMarkers } from './RatingHistoryChart';
import SegmentedTabBar from './SegmentedTabBar';
import Delta from './Delta';
import TrendChart from './TrendChart';
import { useThemeMode } from '../context/ThemeModeContext';
import type { RatingHistoryPoint } from '../lib/api';
import { cleanTrend, defaultRange, monthDay, rangeLabel, sliceByRange, TREND_RANGES, trendCaption, trendDelta, trendHeadline, type TrendRange } from '../lib/playerPage';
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
  // Data resets are annotated, never drawn as a spike: the line and the change use the cleaned series.
  const cleaned = useMemo(() => cleanTrend(points), [points]);
  const clean = cleaned.points;
  const range = picked ?? defaultRange(clean);
  const slice = useMemo(() => sliceByRange(clean, range), [clean, range]);
  const caption = trendCaption(clean, range, status, firstDate);
  const delta = trendDelta(slice);
  const latest = currentRating ?? clean[clean.length - 1]?.rating ?? null;
  const read = trendHeadline(delta, latest);
  const inRange = new Set(sliceByRange([...clean, ...cleaned.resets], range).map((p) => p.date));
  const shownResets = cleaned.resets.filter((r) => inRange.has(r.date));
  const markers = resetMarkers(shownResets.map((r) => ({ date: slice.length && r.date < slice[0].date ? slice[0].date : r.date, rating: r.rating })));
  const lineColor = delta?.direction === 'up' ? colors.deltaUp : delta?.direction === 'down' ? colors.deltaDown : undefined;

  return (
    <View testID="player-trend">
    <AccentCard style={styles.section}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <AppText style={styles.eyebrow}>Value trend</AppText>
          {caption.headline && delta && read ? (
            <>
              <AppText style={styles.delta} testID="player-trend-headline">
                {read.headline}
              </AppText>
              <View testID="player-trend-delta" accessibilityLabel={caption.headline}>
                {delta.delta === 0 ? (
                  <AppText style={styles.note}>{read.detail}</AppText>
                ) : (
                  <Delta value={delta.delta} label={`over ${delta.spanDays} day${delta.spanDays === 1 ? '' : 's'}`} size={FS.bodySm} />
                )}
              </View>
            </>
          ) : latest != null ? (
            <AppText style={styles.delta} testID="player-trend-current">
              Rating {latest}
            </AppText>
          ) : null}
        </View>
        {clean.length >= 2 ? (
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
          markers={markers}
          testID="player-trend-chart"
        />
      ) : null}
      <AppText style={styles.note} testID="player-trend-note">
        {caption.note}
        {shownResets.length ? ` Data reset ${shownResets.map((r) => monthDay(r.date)).join(', ')}: ${shownResets.some((r) => r.kind === 'step') ? 'the rating was recalculated, so the line starts after it' : 'that day is left out of the line'}.` : ''}
        {!caption.chart && latest != null && caption.headline == null && clean.length === 1 ? ` Latest rating ${latest}.` : ''}
      </AppText>
    </AccentCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
    headText: { gap: 2, flex: 1 },
    // The 30D / 90D / 1Y toggle sits in the header row, beside the headline, never over the plot.
    range: { width: 168 },
    section: { gap: spacing.md },
    eyebrow: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
    delta: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    note: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
