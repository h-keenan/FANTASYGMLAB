import React, { useMemo, useState } from 'react';
import Delta from './Delta';
import { roundupHero } from '../lib/computedSurface';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useIsRestoring, useQuery } from '@tanstack/react-query';

import AccentCard from './AccentCard';
import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import PositionBadge from './PositionBadge';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PlayerLine from './PlayerLine';
import PremiumLock from './PremiumLock';
import RefreshFailedStrip from './RefreshFailedStrip';
import { useLastGood } from '../lib/lastGood';
import PageControlRow, { WeekSelect } from './PageControlRow';
import SkeletonBlock from './Skeleton';
import {
  api,
  type RoundupBeatStarterItem,
  type RoundupBenchCallout,
  type RoundupDecentBenchItem,
  type RoundupResponse,
  type RoundupSwap,
  type WeeklyRoundup,
} from '../lib/api';
import { accentTokenColor } from '../lib/destinationAccent';
import { toUserErrorMessage } from '../lib/errorMessages';
import { queryKeys } from '../lib/queryKeys';
import {
  BENCH_CARD_COPY,
  PREDICTABILITY_LABEL,
  beatMarginLabel,
  beatStarterNote,
  benchCardItems,
  calloutDetail,
  calloutNumbers,
  formatPoints,
  predictabilityToken,
  regretBarPercent,
  roundupReasonMessage,
  roundupWeeks,
  swapLine,
} from '../lib/roundupPresentation';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import PlayerName from './PlayerName';
import { PlayerTap } from './PlayerOpenContext';

/**
 * League Recaps > Roundup: your lineup against the best one you could have
 * set for a completed week (GET .../roundup, modules/weekly_roundup.py).
 * Starters vs optimal, each missed swap tagged foreseeable / coin flip /
 * unforeseeable, a takeaway and the season bench-regret tally. Free gets the
 * headline numbers plus the biggest swap; the server withholds the rest.
 * Mirrors web-next's LeagueRoundupTab.
 */
export default function RoundupPanel({
  leagueId,
  leagueName,
  initialWeek,
  bottomInset,
  leading = null,
}: {
  leagueId: string;
  leagueName: string;
  initialWeek?: number;
  bottomInset: number;
  /** The page's section and recap-view selects: first in the one control row. */
  leading?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isRestoring = useIsRestoring();
  const [week, setWeek] = useState<number | undefined>(initialWeek);
  const query = useQuery({
    queryKey: queryKeys.roundup(leagueId, week),
    queryFn: () => api.getLeagueRoundup(leagueId, week != null ? { week } : undefined),
    enabled: !isRestoring,
    // Keep the previous WEEK while another loads, never another league's roundup.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey.includes(leagueId) ? previous : undefined),
  });
  const { data, heldBack } = useLastGood(leagueId, query.data, query.isPlaceholderData);

  let body: React.ReactNode;
  if (query.isError && !data) {
    body = (
      <ErrorState
        title="Couldn't load your roundup"
        message={toUserErrorMessage(query.error, 'Failed to load your roundup.')}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (!data) {
    body = (
      <View style={styles.stack}>
        <SkeletonBlock width="50%" height={24} />
        <SkeletonBlock height={120} radius={radii.md} />
        <SkeletonBlock height={150} radius={radii.md} />
      </View>
    );
  } else if (!data.roundup) {
    const message = roundupReasonMessage(data.reason);
    body = <EmptyState icon="stats-chart-outline" title={message.title} subtitle={message.subtitle} />;
  } else {
    body = (
      <RoundupBody
        data={data}
        roundup={data.roundup}
        leagueName={leagueName}
        dim={query.isFetching}
      />
    );
  }

  const weeks = data ? roundupWeeks(data.max_completed_week) : [];
  return (
    <View style={styles.flex}>
      <PageControlRow testID="roundup-controls">
        {leading}
        <WeekSelect weeks={weeks} value={data?.week ?? weeks[0] ?? 0} onChange={setWeek} />
      </PageControlRow>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}>
        {/* A week that failed to load leaves the last good week on screen, named by its own week, with Retry. */}
        {query.isError && data ? (
          <RefreshFailedStrip text={heldBack ? `Couldn't load week ${week ?? data.week}. Showing week ${data.week}.` : undefined} onRetry={() => void query.refetch()} testID="roundup-week-failed" />
        ) : null}
        {body}
      </ScrollView>
    </View>
  );
}

function RoundupBody({
  data,
  roundup,
  leagueName,
  dim,
}: {
  data: RoundupResponse;
  roundup: WeeklyRoundup;
  leagueName: string;
  dim: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hidden = Math.max(0, (roundup.swaps_total ?? roundup.swaps.length) - roundup.swaps.length);

  return (
    <View style={[styles.stack, dim && { opacity: 0.6 }]}>
      <AccentCard accent={colors.accent}>
        <AppText style={styles.kicker}>Weekly roundup</AppText>
        <AppText style={styles.heading}>Week {roundup.week}</AppText>
        <View style={styles.statRow}>
          <Stat label="You scored" value={formatPoints(roundup.actual_points)} styles={styles} />
          <Stat label="Best possible" value={formatPoints(roundup.optimal_points)} styles={styles} />
          <Stat label="Left on bench" value={formatPoints(roundup.left_on_bench)} styles={styles} />
        </View>
        <AppText style={styles.body}>{roundup.takeaway}</AppText>
      </AccentCard>

      {roundup.bench_callout ? <BenchCallout callout={roundup.bench_callout} /> : null}
      <DecentBenchCard items={benchCardItems(roundup.bench_highlights?.decent)} />
      <BeatStarterCard items={benchCardItems(roundup.bench_highlights?.beat_starter)} />

      {roundup.swaps.length === 0 ? (
        <AppText style={styles.muted}>No swaps would have gained meaningful points this week.</AppText>
      ) : (
        <View style={styles.stack}>
          <AppText style={styles.sectionTitle}>{data.is_premium ? 'Missed swaps' : 'Biggest miss'}</AppText>
          {roundup.swaps.map((swap) => (
            <SwapCard key={`${swap.slot}-${swap.started.player_id}-${swap.benched.player_id}`} swap={swap} />
          ))}
          {hidden > 0 ? (
            <AppText style={styles.muted}>
              {hidden} more missed swap{hidden === 1 ? '' : 's'} with Pro.
            </AppText>
          ) : null}
        </View>
      )}

      {data.is_premium && roundup.lineup.length > 0 ? (
        <View style={styles.stack}>
          <AppText style={styles.sectionTitle}>Your lineup vs the best one</AppText>
          <View style={styles.lineupCard}>
            {roundup.lineup.map((row, index) => {
              const changed = row.actual.player_id !== row.optimal.player_id;
              return (
                <View key={`${row.slot}-${index}`} style={styles.lineupRow}>
                  <View style={styles.slotCell}>
                    <PositionBadge position={row.slot} />
                  </View>
                  {row.actual.player_id ? (
                    <PlayerTap player={{ id: row.actual.player_id, name: row.actual.name }} style={{ flex: 1, minWidth: 0 }}>
                     <View>
                      <PlayerName name={row.actual.name} style={[styles.lineupName, changed && styles.muted]} />
                      <AppText style={[styles.lineupName, changed && styles.muted]}>{formatPoints(row.actual.points)}</AppText>
                     </View>
                    </PlayerTap>
                  ) : (
                    <AppText style={[styles.lineupName, changed && styles.muted]}>Empty</AppText>
                  )}
                  {row.optimal.player_id ? (
                    <PlayerTap player={{ id: row.optimal.player_id, name: row.optimal.name }} style={{ flex: 1, minWidth: 0 }}>
                     <View>
                      <PlayerName name={row.optimal.name} style={[styles.lineupName, changed && { color: colors.success, fontWeight: '700' }]} />
                      <AppText style={[styles.lineupName, changed && { color: colors.success, fontWeight: '700' }]}>{formatPoints(row.optimal.points)}</AppText>
                     </View>
                    </PlayerTap>
                  ) : (
                    <AppText style={[styles.lineupName, changed && { color: colors.success, fontWeight: '700' }]}>Empty</AppText>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {data.is_premium && data.season ? (
        <View style={styles.stack}>
          <AppText style={styles.sectionTitle}>Bench regret, season to date</AppText>
          <AccentCard accent={colors.violet}>
            {(() => {
              const hero = roundupHero(data.season);
              return hero ? (
                <View style={{ gap: 2 }} testID="season-hero">
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 12 }}>
                    <AppText style={{ fontSize: FS.display, fontWeight: '800', color: colors.textPrimary }} testID="season-hero-share">
                      {hero.share}
                    </AppText>
                    <Delta value={hero.avgLostPerWeek} decimals={1} suffix=" / wk" label="left on the bench" testID="season-hero-delta" />
                  </View>
                  <AppText style={styles.body}>of your lost points were foreseeable</AppText>
                  <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{hero.caption}</AppText>
                </View>
              ) : (
                <AppText style={styles.body}>{data.season!.summary}</AppText>
              );
            })()}
            {(() => {
              const worst = Math.max(0, ...data.season.weeks.map((w) => w.left_on_bench));
              return data.season.weeks.map((w) => (
                <View key={w.week} style={styles.regretRow}>
                  <AppText style={styles.regretWeek}>Wk {w.week}</AppText>
                  <View style={styles.regretTrack}>
                    <View style={[styles.regretFill, { width: `${regretBarPercent(w.left_on_bench, worst)}%`, backgroundColor: colors.violet }]} />
                  </View>
                  <AppText style={styles.regretValue}>{formatPoints(w.left_on_bench)}</AppText>
                </View>
              ));
            })()}
          </AccentCard>
        </View>
      ) : null}

      {!data.is_premium && data.upsell ? (
        <PremiumLock
          title={data.upsell.title}
          cta={data.upsell?.cta}
          description={data.upsell.body}
          feature="weekly_roundup"
          leagueName={leagueName}
        />
      ) : null}

      <AppText style={styles.method}>{data.method}</AppText>
    </View>
  );
}

function BenchCallout({ callout }: { callout: RoundupBenchCallout }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { lostBy, left } = calloutNumbers(callout);
  return (
    <AccentCard accent={colors.accent}>
      <AppText style={styles.kicker}>{BENCH_CARD_COPY.calloutKicker}</AppText>
      <AppText style={styles.calloutLine} testID="bench-callout">
        You lost by {lostBy} and left <AppText style={[styles.calloutLine, { color: colors.success }]}>{left}</AppText> on the bench.
      </AppText>
      <AppText style={styles.small}>{calloutDetail(callout)}</AppText>
    </AccentCard>
  );
}

function BenchCard({ title, subtitle, testID, children }: { title: string; subtitle: string; testID: string; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <AnimatedCard style={styles.benchCard} testID={testID}>
      <View style={{ gap: spacing.xs }}>
        <AppText style={styles.cardTitle}>{title}</AppText>
        <AppText style={styles.small}>{subtitle}</AppText>
      </View>
      <View style={styles.rows}>{children}</View>
    </AnimatedCard>
  );
}

function DecentBenchCard({ items }: { items: RoundupDecentBenchItem[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (items.length === 0) return null;
  return (
    <BenchCard title={BENCH_CARD_COPY.decent.title} subtitle={BENCH_CARD_COPY.decent.subtitle} testID="bench-card-decent">
      {items.map((item) => (
        <View key={item.player_id} style={styles.nestedRow}>
          <PlayerLine
            playerId={item.player_id}
            name={item.name}
            position={item.position}
            detail={item.rank_phrase}
            value={formatPoints(item.points)}
            valueTone="positive"
          />
        </View>
      ))}
    </BenchCard>
  );
}

function BeatStarterCard({ items }: { items: RoundupBeatStarterItem[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (items.length === 0) return null;
  return (
    <BenchCard title={BENCH_CARD_COPY.beat.title} subtitle={BENCH_CARD_COPY.beat.subtitle} testID="bench-card-beat">
      {items.map((item) => (
        <View key={item.player_id} style={[styles.nestedRow, { gap: spacing.sm }]}>
          <PlayerLine
            playerId={item.player_id}
            name={item.name}
            position={item.position}
            detail="Bench"
            value={formatPoints(item.points)}
            valueTone="positive"
          />
          <PlayerTap player={{ id: item.beat.player_id, name: item.beat.name, position: item.beat.position }}>
            <View style={styles.beatRow}>
              <PlayerAvatarSlot player={{ id: item.beat.player_id, name: item.beat.name, position: item.beat.position }} tier="dense" />
              <AppText style={styles.beatNote}>{beatStarterNote(item)}</AppText>
              <AppText style={[styles.beatMargin, { color: colors.success }]}>{beatMarginLabel(item)}</AppText>
            </View>
          </PlayerTap>
        </View>
      ))}
    </BenchCard>
  );
}

function Stat({
  label,
  value,
  color,
  styles,
}: {
  label: string;
  value: string;
  color?: string;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.stat}>
      <AppText style={[styles.statValue, color ? { color } : null]}>{value}</AppText>
      <AppText style={styles.statLabel}>{label}</AppText>
    </View>
  );
}

function SwapCard({ swap }: { swap: RoundupSwap }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const accent = accentTokenColor(colors, predictabilityToken(swap.predictability));
  return (
    <AccentCard accent={accent} compact>
      <View style={styles.swapHeader}>
        <AppText style={[styles.tag, { color: accent }]}>{PREDICTABILITY_LABEL[swap.predictability]}</AppText>
        <AppText style={styles.gain}>+{formatPoints(swap.gain)} pts</AppText>
      </View>
      <AppText style={styles.swapLine}>{swapLine(swap)}</AppText>
      <View style={styles.reasonRow}>
        <PositionBadge position={swap.slot} />
        <AppText style={[styles.muted, styles.reasonText]}>{swap.reason}</AppText>
      </View>
      {swap.started_projection && swap.benched_projection ? (
        <AppText style={styles.small}>
          Projected before the week: {swap.started.name} {formatPoints(swap.started_projection.points)}, {swap.benched.name}{' '}
          {formatPoints(swap.benched_projection.points)}
        </AppText>
      ) : null}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingVertical: 0, gap: spacing.md },
    stack: { gap: spacing.md },
    kicker: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    heading: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    statRow: { flexDirection: 'row', justifyContent: 'space-between' },
    stat: { flex: 1, alignItems: 'center', gap: 2 },
    statValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    statLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    body: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textPrimary },
    sectionTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    muted: { fontSize: FS.label, color: colors.textSecondary },
    small: { fontSize: FS.caption, color: colors.textTertiary },
    method: { fontSize: FS.caption, lineHeight: 17, color: colors.textTertiary },
    calloutLine: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    benchCard: { padding: spacing.lg, gap: spacing.md },
    cardTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    rows: { gap: spacing.sm },
    nestedRow: { backgroundColor: colors.glassInset, borderColor: colors.glassBorder, borderWidth: 1, borderRadius: radii.md, padding: spacing.md },
    beatRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.glassBorder, paddingTop: spacing.sm },
    beatNote: { flex: 1, fontSize: FS.caption, color: colors.textPrimary },
    beatMargin: { fontSize: FS.caption, fontWeight: '700' },
    swapHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    tag: { fontSize: FS.caption, fontWeight: '800' },
    gain: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    swapLine: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    reasonRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    reasonText: { flex: 1 },
    lineupCard: { borderWidth: 1, borderColor: colors.cardBorder, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
    lineupRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    slotCell: { width: 52 },
    lineupName: { flex: 1, fontSize: FS.label, color: colors.textPrimary },
    regretRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    regretWeek: { width: 40, fontSize: FS.caption, color: colors.textTertiary },
    regretTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.cardBorder, overflow: 'hidden' },
    regretFill: { height: 8, borderRadius: 4 },
    regretValue: { width: 44, textAlign: 'right', fontSize: FS.caption, fontWeight: '700', color: colors.textPrimary },
  });
}
