import React, { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from './AppText';
import Button from './Button';
import CircularProgressRing from './CircularProgressRing';
import EmptyState from './EmptyState';
import MetricCard from './MetricCard';
import MeterRow, { confidenceLevelFor } from './ConfidenceMeter';
import PlayerQuickViewSheet, { Section, type SimPqvSections } from './PlayerQuickViewSheet';
import ProspectReportForm, { type ReportDraft, type ReportFlash } from './ProspectReportForm';
import { SkeletonBlock } from './Skeleton';
import ToneBadge from './ToneBadge';
import WeeklyPointsChart from './WeeklyPointsChart';
import { useThemeMode } from '../context/ThemeModeContext';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { api, type CollegeProspect } from '../lib/api';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { stubPlayer } from '../lib/playerQuickView';
import { PROSPECT_SHEET_PAUSED } from '../lib/collegeScoutingCopy';
import {
  ADP_EMPTY_REASON,
  CROWD_EMPTY_REASON,
  NO_STATS_REASON,
  PPA_MEANS,
  PROJECTED_EMPTY_REASON,
  PROSPECT_SOURCE_NAME,
  PROSPECT_SOURCE_URL,
  adpHeroTile,
  advancedTiles,
  classShort,
  classYearLabel,
  gameStatLine,
  handOffPlayerId,
  heightLabel,
  hometownLine,
  lastSeasonHeroTile,
  prospectWeeklySeries,
  recruitingTiles,
  roundHeroTile,
  seasonTables,
  whyScoreNote,
  whyScoreRows,
  type ProspectProfileResponse,
  type ProspectProjectedRating,
  type ProspectTile,
} from '../lib/prospectProfile';
import { overallRatingColor } from '../lib/percentile';
import { spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

interface LoadState {
  profile: ProspectProfileResponse | null;
  failed: boolean;
  done: boolean;
}

function Tiles({ tiles }: { tiles: ProspectTile[] }) {
  const styles = useMemo(() => StyleSheet.create({ grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm } }), []);
  return (
    <View style={styles.grid}>
      {tiles.map((t) => (
        <MetricCard key={t.label} label={t.label} value={t.value} note={t.note || undefined} />
      ))}
    </View>
  );
}

/**
 * The college prospect detail sheet. It IS the shared player quick view (same sheet, hero header, swipeable tabs and
 * weekly chart as an NFL or Fantasy Sim player), fed a prospect's own sections through `customSections`: Overview (crowd
 * grade, round, ADP, your report, watchlist), Stats (CFBD season lines, advanced, weekly chart) and Profile (recruiting,
 * hometown). Basics are free; advanced metrics are Pro (the server withholds them and sets advanced_locked). Drafted + mapped hands
 * off to the normal NFL card. Web twin: web-next/src/components/ProspectSheet.tsx.
 */
export default function ProspectSheet({
  prospect,
  draft,
  flash,
  busy,
  canScout,
  scoutPaused = false,
  onDraftChange,
  onSubmit,
  onRemove,
  onToggleWatchlist,
  onClose,
}: {
  prospect: CollegeProspect;
  draft: ReportDraft;
  flash: ReportFlash | null;
  busy: boolean;
  /** Grading and following are Pro; a free viewer sees a Pro note in their place. */
  canScout: boolean;
  /** Pro, but the person's own followed list and grades could not be read: grading and following wait until a re-read works. */
  scoutPaused?: boolean;
  onDraftChange: (next: ReportDraft) => void;
  onSubmit: () => void;
  onRemove: () => Promise<boolean>;
  onToggleWatchlist: () => void;
  onClose: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { openPlayer } = usePlayerQuickView();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [state, setState] = useState<LoadState>({ profile: null, failed: false, done: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.getProspectProfile(prospect.id)
      .then((profile) => {
        if (!cancelled) setState({ profile: profile.ok ? profile : null, failed: !profile.ok && profile.reason !== 'not_found', done: true });
      })
      .catch(() => {
        if (!cancelled) setState({ profile: null, failed: true, done: true });
      });
    return () => {
      cancelled = true;
    };
  }, [prospect.id, attempt]);

  const { profile } = state;
  const handOffId = handOffPlayerId(prospect) ?? (profile?.prospect?.drafted ? handOffPlayerId(profile.prospect) : null);
  useEffect(() => {
    if (!handOffId) return;
    onClose();
    // The player sheet is another pop-up: it waits until this one is really gone (lib/afterOverlays.ts) instead of racing its dismissal.
    // Not cancelled on unmount: closing this sheet unmounts it, and the hand-off must still happen.
    closeOverlaysThen(() =>
      openPlayer(stubPlayer({ player_id: handOffId, name: prospect.name, position: prospect.position, team: profile?.prospect?.nfl_team }), { sourceLabel: 'Drafted prospect' }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handOffId]);

  if (handOffId) return null;

  const aggregate = prospect.aggregate;
  const hasReport = prospect.my_report != null;
  const link = (url: string) => void Linking.openURL(url).catch(() => {});

  const source = (
    <AppText style={styles.muted} testID="prospect-source">
      Source:{' '}
      <AppText style={styles.link} onPress={() => link(profile?.source?.url ?? PROSPECT_SOURCE_URL)} accessibilityRole="link">
        {profile?.source?.name ?? PROSPECT_SOURCE_NAME}
      </AppText>
      {profile?.source?.as_of ? ` · updated ${profile.source.as_of}` : ''}
    </AppText>
  );

  const rating: ProspectProjectedRating | null = profile?.projected_rating ?? prospect.projected_rating ?? null;
  const classYear = profile?.bio?.class_year ?? prospect.class_year ?? null;
  const crowdGrade = aggregate.avg_grade != null && aggregate.scout_count > 0;
  const round = roundHeroTile(aggregate.avg_round_projection, aggregate.scout_count);
  const adp = state.done ? profile?.adp ?? null : null;
  const adpTile = adpHeroTile(adp);
  const whyRows = whyScoreRows(rating);

  const overview = (
    <View style={styles.stack} testID="prospect-overview">
      <Section title="Why this score">
        {rating && whyRows.length > 0 ? (
          <View style={styles.stack} testID="prospect-why-score">
            <View style={styles.rowBetween}>
              <ToneBadge label={`${rating.confidence} confidence`} color={colors.accent} size="xs" />
            </View>
            <AppText style={styles.muted}>{whyScoreNote(rating)}</AppText>
            {whyRows.map((row) => (
              <View key={row.key} style={styles.why} testID={`why-${row.key}`}>
                <View style={styles.rowBetween}>
                  <AppText style={styles.strong}>
                    {row.label} <AppText style={styles.muted}>{`weight ${row.weight}%`}</AppText>
                  </AppText>
                  <AppText style={[styles.score, row.value == null && { color: colors.textTertiary }]}>{row.value ?? 'N/A'}</AppText>
                </View>
                <View style={styles.barTrack} accessibilityElementsHidden>
                  <View style={[styles.barFill, { width: `${row.value ?? 0}%` }]} />
                </View>
                <AppText style={styles.line}>{row.value == null ? 'No data for him yet, so this input is left out.' : row.line}</AppText>
              </View>
            ))}
          </View>
        ) : (
          <AppText style={styles.line} testID="prospect-no-rating">No projected score yet. It needs a season of college stats; we will add it as soon as his are in.</AppText>
        )}
      </Section>
      <Section title="Crowd scouting">
        {aggregate.scout_count > 0 ? (
          <MeterRow label="Signal" value={aggregate.scout_count >= 8 ? 'high' : aggregate.scout_count >= 3 ? 'medium' : 'low'} level={confidenceLevelFor(aggregate.scout_count >= 8 ? 'high' : aggregate.scout_count >= 3 ? 'medium' : 'low')} color={colors.accent} />
        ) : null}
        <View style={styles.tiles} testID="prospect-crowd-tiles">
          <MetricCard label="Crowd grade" value={crowdGrade ? aggregate.avg_grade!.toFixed(1) : 'N/A'} note={crowdGrade ? `${aggregate.scout_count} ${aggregate.scout_count === 1 ? 'scout' : 'scouts'}` : CROWD_EMPTY_REASON} centered />
          <MetricCard label="Avg round" value={round.value === '—' ? 'N/A' : round.value} note={round.value === '—' ? CROWD_EMPTY_REASON : round.note} centered />
          <MetricCard label="Rookie ADP" value={adp ? adpTile.value : 'N/A'} note={adp ? adpTile.note : ADP_EMPTY_REASON} centered />
        </View>
        <AppText style={styles.strong}>
          {crowdGrade ? `${aggregate.avg_grade!.toFixed(1)} avg · ${aggregate.scout_count} ${aggregate.scout_count === 1 ? 'scout' : 'scouts'}` : 'Not yet scouted'}
        </AppText>
        {prospect.my_report?.grade != null ? <AppText style={styles.accent}>Your grade: {prospect.my_report.grade}/5</AppText> : null}
        {state.done && profile?.adp?.source ? <AppText style={styles.muted}>Rookie ADP from {profile.adp.source.source}.</AppText> : null}
        {canScout && !scoutPaused ? <Button label={prospect.on_watchlist ? 'Unfollow' : 'Follow'} variant="secondary" size="sm" onPress={onToggleWatchlist} /> : null}
      </Section>
      {canScout && scoutPaused ? (
        <AppText style={styles.muted} testID="prospect-scout-paused">{PROSPECT_SHEET_PAUSED}</AppText>
      ) : canScout ? (
        <Section title={hasReport ? 'Your report' : `Scout ${prospect.name}`}>
          <ProspectReportForm hasReport={hasReport} draft={draft} flash={flash} busy={busy} onDraftChange={onDraftChange} onSubmit={onSubmit} onRemove={onRemove} />
        </Section>
      ) : (
        <View style={styles.lock} testID="prospect-scout-lock">
          <ToneBadge label="Pro" color={colors.premium} />
          <AppText style={styles.lockText}>Grading prospects and following them is part of Pro.</AppText>
          <Button label="See Pro" variant="primary" size="sm" onPress={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} />
        </View>
      )}
    </View>
  );

  const stats = (() => {
    if (!state.done) return <SkeletonBlock height={160} />;
    if (state.failed) return <EmptyState
          title="Stats didn't load"
          subtitle="Check your connection and try again."
          actionLabel="Try again"
          onPressAction={() => {
            setState({ profile: null, failed: false, done: false });
            setAttempt((n) => n + 1);
          }}
        />;
    const seasons = profile?.seasons ?? [];
    const series = prospectWeeklySeries(profile?.weekly ?? null);
    if (seasons.length === 0 && !series) {
      return (
        <View style={styles.stack}>
          <EmptyState title="No college stats yet" subtitle={NO_STATS_REASON} />
          {source}
        </View>
      );
    }
    const adv = advancedTiles(profile?.advanced, prospect.position);
    const games = (profile?.weekly?.games ?? []).filter((g) => g.fantasy_points != null).slice(-5).reverse();
    const tables = seasonTables(seasons, prospect.position);
    const newest = seasons[0];
    return (
      <View style={styles.stack} testID="prospect-stats">
        {tables.length > 0 ? (
          <Section title="Season by season">
            {tables.map((table) => (
              <View key={table.title} style={styles.table} testID={`season-table-${table.title.toLowerCase()}`}>
                <AppText style={styles.tableTitle}>{table.title}</AppText>
                <View style={styles.tableRow}>
                  {table.columns.map((col, i) => (
                    <AppText key={col} style={[styles.th, i === 0 ? styles.cellFirst : styles.cell]}>{col}</AppText>
                  ))}
                </View>
                {table.rows.map((row) => (
                  <View key={row.season} style={[styles.tableRow, styles.tableRowBorder]}>
                    <AppText style={[styles.td, styles.cellFirst, styles.strong]}>{row.season}</AppText>
                    {row.cells.map((c, i) => (
                      <AppText key={i} style={[styles.td, styles.cell, c === 'N/A' && { color: colors.textTertiary }]}>{c}</AppText>
                    ))}
                  </View>
                ))}
              </View>
            ))}
            {newest?.fantasy_points != null ? <AppText style={styles.muted}>College fantasy points, {newest.season} (derived): {newest.fantasy_points.toFixed(1)}</AppText> : null}
          </Section>
        ) : null}
        {adv.length > 0 ? (
          <Section title="How efficient is he">
            <Tiles tiles={adv} />
            <View style={styles.callout} testID="prospect-what-this-means">
              <AppText style={styles.line}>
                <AppText style={styles.strong}>What this means: </AppText>
                {PPA_MEANS}
              </AppText>
            </View>
          </Section>
        ) : profile?.advanced_locked ? (
          <View style={styles.lock} testID="prospect-advanced-lock">
            <ToneBadge label="Pro" color={colors.premium} />
            <AppText style={styles.lockText}>Advanced metrics: PPA and usage</AppText>
            <Button label="See Pro" variant="primary" size="sm" onPress={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} />
          </View>
        ) : null}
        {series ? (
          <Section title={`Points by week · ${series.season}`}>
            <WeeklyPointsChart weeks={series.weeks} pointsLabel="college pts" />
            <AppText style={styles.muted}>Derived from {PROSPECT_SOURCE_NAME} stat lines (PPR, no fumbles).</AppText>
            {games.map((g) => (
              <AppText key={g.week} style={styles.line}>
                <AppText style={styles.strong}>{`Wk ${g.week}${g.opponent ? ` vs ${g.opponent}` : ''}`}</AppText>
                {` · ${gameStatLine(g, prospect.position)}`}
              </AppText>
            ))}
          </Section>
        ) : null}
        {source}
      </View>
    );
  })();

  const profileTab = (() => {
    if (!state.done) return <SkeletonBlock height={100} />;
    const recruiting = recruitingTiles(profile?.recruiting);
    const hometown = hometownLine(profile?.recruiting, profile?.bio?.hometown);
    const bits = [classYearLabel(profile?.bio?.class_year), prospect.school, hometown ? `From ${hometown}` : null].filter((b): b is string => Boolean(b));
    if (recruiting.length === 0 && bits.length <= 1) {
      return (
        <View style={styles.stack}>
          <EmptyState title="No profile yet" subtitle="Recruiting and hometown fill in weekly." />
          {source}
        </View>
      );
    }
    return (
      <View style={styles.stack} testID="prospect-profile">
        <Section title="Recruiting">
          {recruiting.length > 0 ? <Tiles tiles={recruiting} /> : <AppText style={styles.line}>No recruiting rank on file.</AppText>}
          {bits.length > 0 ? <AppText style={styles.line}>{bits.join(' · ')}</AppText> : null}
        </Section>
        {source}
      </View>
    );
  })();

  const metaBits = [classYearLabel(classYear), heightLabel(profile?.bio?.height_in ?? prospect.height_in), (profile?.bio?.weight_lb ?? prospect.weight_lb) ? `${profile?.bio?.weight_lb ?? prospect.weight_lb} lb` : null].filter((b): b is string => Boolean(b));
  const sections: SimPqvSections = {
    overview,
    heroGrade: (
      <View accessible accessibilityRole="image" accessibilityLabel={rating ? `Projected score ${rating.value}` : `Projected score N/A. ${PROJECTED_EMPTY_REASON}`} testID="prospect-projected-tile">
        <CircularProgressRing percent={rating ? Math.max(0, Math.min(99, Math.round(rating.value))) : 0} size={52} strokeWidth={4} color={rating ? overallRatingColor(rating.value, colors) : undefined} valueLabel={rating ? String(rating.value) : '—'} valueFontScale={20 / 52} />
      </View>
    ),
    heroTiles: [lastSeasonHeroTile(prospect.position, prospect.last_season ?? (profile?.seasons?.[0] ? { ...profile.seasons[0] } : null)) ?? { label: 'Last season', value: 'N/A', note: 'No stats yet' }, { label: 'Class', value: classShort(classYear) ?? 'N/A', note: prospect.draft_year ? `Eligible ${prospect.draft_year}` : '' }],
    headerMeta: { line: metaBits.join(' · ') || `${prospect.draft_year ?? ''} class`, logo: profile?.bio?.school_logo_url ?? prospect.school_logo_url ?? null },
    stats,
    profile: profileTab,
  };

  return (
    <PlayerQuickViewSheet
      request={{ player: stubPlayer({ player_id: `prospect-${prospect.id}`, name: prospect.name, position: prospect.position, team: prospect.school }), league: null, sourceLabel: 'College prospect' }}
      onClose={onClose}
      remote={false}
      customSections={sections}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    link: { fontSize: FS.caption, color: colors.accent },
    strong: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    accent: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    line: { fontSize: FS.bodySm, color: colors.textSecondary },
    lock: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    lockText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary, minWidth: 140 },
    tiles: { flexDirection: 'row', gap: spacing.sm },
    rowBetween: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
    why: { gap: 4 },
    score: { fontSize: FS.body, fontWeight: '800', color: colors.accent },
    barTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    table: { gap: 2 },
    tableTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
    tableRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    th: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    td: { fontSize: FS.bodySm, color: colors.textPrimary },
    cellFirst: { width: 52 },
    cell: { flex: 1, textAlign: 'right' },
    callout: { padding: spacing.sm, borderRadius: 12, backgroundColor: colors.accentMuted },
  });
}
