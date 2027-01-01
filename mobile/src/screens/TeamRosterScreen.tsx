import { rosterHiddenNote } from '../lib/rosterHiddenNote';
import { TERMS } from '../lib/terms';
import { useValuationLens } from '../context/ValuationLensContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { fetchMissingPlayersById, mergeSearchMatches } from '../lib/leaguePlayerSearch';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import ValueStat from '../components/ValueStat';
import SectionHeading from '../components/SectionHeading';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AnalyticsSection from '../components/AnalyticsSection';
import AnimatedCard from '../components/AnimatedCard';
import ProgressiveRows from '../components/ProgressiveRows';
import { SkeletonPage } from '../components/Skeleton';
import EmptyState from '../components/EmptyState';
import GridBackground from '../components/GridBackground';
import MetricCard from '../components/MetricCard';
import OverallRatingBadge from '../components/OverallRatingBadge';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import InfoMark from '../components/InfoMark';
import { waiverInjuryDisplay } from '../components/WaiverRecommendationCard';
import ValuesCredit from '../components/ValuesCredit';
import { api, type PlayerSummary, type RankedPlayer, type TeamRanking } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, percentileColor, percentileFromRank } from '../lib/percentile';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import ErrorState from '../components/ErrorState';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'TeamRoster'>;

const POSITION_ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];

function toRankedPlayer(playerId: string, summary: PlayerSummary | undefined): RankedPlayer {
  return {
    player_id: playerId,
    name: summary?.full_name ?? null,
    position: summary?.position ?? null,
    team: summary?.team ?? null,
    age: summary?.age ?? null,
    status: summary?.status ?? null,
    injury_status: summary?.injury_status ?? null,
    tier: null,
    score: null,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: null,
  };
}

function positionSortKey(position: string | null): number {
  const index = POSITION_ORDER.indexOf(position ?? '');
  return index === -1 ? POSITION_ORDER.length : index;
}

type IoniconName = React.ComponentProps<typeof MetricCard>['icon'];

interface RankMetric {
  key: string;
  label: string;
  /** Leading glyph on the tile label — same icon choice per metric as
   * TeamAnalysisPanel's identical rank matrix (My Team's Analysis tab for
   * your own roster), so the two duplicate tile grids stay visually
   * consistent instead of diverging now that one of them has icons. */
  icon: IoniconName;
  rank: number | null;
  /** 2+ teams share this exact dense rank — renders "T4" instead of "#4"
   * (see modules.league_rankings.add_rank_tie_metadata on the backend). */
  tied: boolean;
  /**
   * Roster Power/Franchise link out to the full league rankings (Teams screen) —
   * the other metrics here have no equivalent standalone screen to open.
   *
   * TeamAnalysisPanel's own copy of this same rank matrix (My Team's
   * Analysis tab, viewing *your own* roster) made Draft Capital/Starters/
   * Bench tappable too — Draft Capital opens Draft Center (which shows the
   * signed-in user's own draft-capital rank), and Starters/Bench switch
   * that screen's own local Overview/Bench tabs. None of those translate
   * here: this screen has no Overview/Bench tabs to switch to (it's one
   * continuous roster grouped by position), and Draft Center's "mine" scope
   * always resolves to the *signed-in user's* roster via their linked
   * Sleeper account — it can't be pointed at an arbitrary `rosterId`, so
   * wiring it here would show the viewer's own draft capital while
   * captioned with someone else's team. Age still has no destination
   * anywhere (see TeamAnalysisPanel's identical note). So this duplicate
   * intentionally keeps only Roster Power/Franchise tappable rather than forcing
   * the other three into destinations that don't apply to a read-only
   * league-mate view.
   */
  tappable?: boolean;
}

function buildRankMetrics(ranking: TeamRanking): RankMetric[] {
  const metrics: RankMetric[] = [
    { key: 'power', label: 'Roster Power', icon: 'flash', rank: ranking.power_rank, tied: ranking.power_rank_tied, tappable: true },
    { key: 'franchise', label: TERMS.longTerm, icon: 'star', rank: ranking.franchise_rank, tied: ranking.franchise_rank_tied, tappable: true },
    { key: 'draft', label: 'Draft Capital', icon: 'file-tray-stacked-outline', rank: ranking.draft_capital_rank, tied: ranking.draft_capital_rank_tied },
    { key: 'starters', label: 'Starters', icon: 'american-football-outline', rank: ranking.starter_rank, tied: ranking.starter_rank_tied },
    { key: 'bench', label: 'Bench', icon: 'people-outline', rank: ranking.bench_rank, tied: ranking.bench_rank_tied },
    { key: 'age', label: 'Age', icon: 'hourglass-outline', rank: ranking.age_rank, tied: ranking.age_rank_tied },
  ];
  return metrics.filter((metric) => metric.rank != null);
}

type RosterSection = { title: string; data: RankedPlayer[] };

/** How long a loaded roster is reused when the page is focused again. */
const ROSTER_FOCUS_FRESH_MS = 60_000;

export default function TeamRosterScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const { showExplanations } = useDensity();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { ownerName, playerIds, leagueId, leagueName, rosterId } = route.params;
  const { lens, lensReady } = useValuationLens(leagueId);
  const [players, setPlayers] = useState<RankedPlayer[]>([]);
  const [ranking, setRanking] = useState<TeamRanking | null>(null);
  const [leagueSize, setLeagueSize] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pulling, setPulling] = useState(false);
  // Players on this roster that have no record yet (a new rookie or defence): counted, not silently dropped.
  const [hiddenCount, setHiddenCount] = useState(0);

  useScreenHeaderTitle(navigation, ownerName, leagueName);

  const loadedAt = useRef<{ key: string; base: string; at: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!lensReady) return undefined;
      let cancelled = false;

      // Coming back to this page within the freshness window keeps what is on screen: no skeleton, no second read.
      const baseKey = `${leagueId}|${lens}|${rosterId}`;
      const loadKey = `${baseKey}|${reloadToken}`;
      if (loadedAt.current && loadedAt.current.key === loadKey && Date.now() - loadedAt.current.at < ROSTER_FOCUS_FRESH_MS) return undefined;

      async function load() {
        setError(null);
        // The skeleton is for the first load only; a later refresh keeps the rows already shown.
        if (!loadedAt.current || loadedAt.current.base !== baseKey) setLoading(true);
        try {
          // The roster is read again by its id (a trade or claim since the card was tapped changes it); the tapped list is the fallback.
          const liveIds = await api
            .getLeagueRosters(leagueId)
            .then((res) => {
              const mine = res.rosters.find((r) => String(r.roster_id) === String(rosterId));
              return mine && Array.isArray(mine.players) && mine.players.length > 0 ? mine.players.map(String) : null;
            })
            .catch(() => null);
          if (cancelled) return;
          const ids = liveIds ?? playerIds;
          const [rankingsResult, summariesById, teamRankingsResult] = await Promise.all([
            api.getLeagueRankings(leagueId, { lens, limit: 300 }),
            api.getPlayers(ids),
            api.getLeagueTeamRankings(leagueId, { lens }).catch(() => ({ ok: true as const, teams: [], reason: 'unavailable' })),
          ]);
          if (cancelled) return;

          // Deep-bench players rank below the top-300 window: resolve them by id so their value and tier show, never a dash.
          const extras = await fetchMissingPlayersById(leagueId, lens, ids, rankingsResult.players);
          if (cancelled) return;
          const rankedById = new Map(mergeSearchMatches(rankingsResult.players, extras).map((p) => [p.player_id, p]));
          const all = ids.map((playerId) => rankedById.get(playerId) ?? toRankedPlayer(playerId, summariesById[playerId]));
          const rows = all
            .filter((row) => row.name !== null || rankedById.has(row.player_id))
            .sort((a, b) => positionSortKey(a.position) - positionSortKey(b.position));
          setPlayers(rows);
          setHiddenCount(all.length - rows.length);

          setLeagueSize(teamRankingsResult.teams.length);
          const matchedRanking = teamRankingsResult.teams.find((team) => team.roster_id === rosterId) ?? null;
          setRanking(matchedRanking);
          loadedAt.current = { key: loadKey, base: baseKey, at: Date.now() };
        } catch (err) {
          if (!cancelled) {
            setError(toUserErrorMessage(err, 'Failed to load roster.'));
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
            setPulling(false);
          }
        }
      }

      void load();
      return () => {
        cancelled = true;
      };
    }, [leagueId, lens, lensReady, playerIds, rosterId, reloadToken]),
  );

  const sections = useMemo<RosterSection[]>(() => {
    const byPosition = new Map<string, RankedPlayer[]>();
    for (const player of players) {
      const key = player.position ?? '—';
      const bucket = byPosition.get(key);
      if (bucket) bucket.push(player);
      else byPosition.set(key, [player]);
    }
    return Array.from(byPosition.entries())
      .sort((a, b) => positionSortKey(a[0]) - positionSortKey(b[0]))
      .map(([title, data]) => ({ title, data }));
  }, [players]);

  if (loading) {
    return <SkeletonPage label="your roster" layout="list" family="team" topInset={headerHeight} />;
  }

  if (error && players.length === 0) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <ErrorState title="Couldn't load this roster" message={error} onRetry={() => setReloadToken((n) => n + 1)} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); setReloadToken((n) => n + 1); }} tintColor={colors.textSecondary} progressViewOffset={headerHeight} />}
      >
        {error && players.length > 0 ? <RefreshFailedStrip onRetry={() => setReloadToken((n) => n + 1)} /> : null}
        <SectionHeading
          title={`${ownerName}'s roster`}
          info={<InfoMark label="this roster" lines={[`${ownerName}'s full roster in ${leagueName}. Real value, rank, and role data for every player they own, grouped by position.`]} />}
        />

        {ranking ? (
          <TeamSnapshotSection
            ranking={ranking}
            leagueSize={leagueSize}
            showExplanations={showExplanations}
            onOpenTeams={() => navigation.navigate('Teams', { leagueId, leagueName })}
          />
        ) : null}

        {sections.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No roster data available"
            subtitle="Sleeper doesn't have records for these player ids, or this roster is empty."
          />
        ) : (
          <>
            <SectionHeading title="Roster" topGap={12} />
            {sections.map((section) => (
              <View key={section.title} style={styles.positionGroup}>
                <AppText style={styles.positionLabel}>{section.title}</AppText>
                <AnimatedCard style={styles.groupCard}>
                  <ProgressiveRows
                    items={section.data}
                    rowHeight={68}
                    renderItem={(player, index) => (
                      <RosterPlayerRow
                        key={player.player_id}
                        player={player}
                        showDivider={index < section.data.length - 1}
                        onPress={() => openQuickView(player, { leagueId, leagueName })}
                      />
                    )}
                  />
                </AnimatedCard>
              </View>
            ))}
          </>
        )}
        {rosterHiddenNote(hiddenCount) ? <AppText style={styles.hiddenNote}>{rosterHiddenNote(hiddenCount)}</AppText> : null}
        <ValuesCredit />
      </ScrollView>
    </View>
  );
}

/**
 * Team-level header for someone else's roster — same MetricCard/percentile
 * primitives MyTeamScreen's TeamAnalyticsSection and Player Detail's Stats
 * tab already use (Magna Carta §25-27), rather than this screen's old
 * bespoke bordered-tile grid with no percentile framing at all. Shows all
 * six TeamRanking rank fields (MyTeam's own snapshot only needs three, since
 * a viewer already knows their own team) plus the fuller archetype
 * breakdown this screen has always carried — strengths/risks/recommendations
 * text a quick "my team" glance doesn't need.
 */
function TeamSnapshotSection({
  ranking,
  leagueSize,
  showExplanations,
  onOpenTeams,
}: {
  ranking: TeamRanking;
  leagueSize: number;
  showExplanations: boolean;
  onOpenTeams: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const metrics = useMemo(() => buildRankMetrics(ranking), [ranking]);
  const outlook = ranking.archetype_label;

  return (
    <AnalyticsSection title="Team Snapshot" icon="podium-outline">
      {ranking.record_label || outlook ? (
        <View style={styles.snapshotHeaderRow}>
          {ranking.record_label ? <AppText style={styles.recordLabel}>{ranking.record_label}</AppText> : null}
          {outlook || ranking.strategy_label ? (
            <View style={styles.outlookRow}>
              {outlook ? (
                <View style={styles.outlookBadge}>
                  <AppText style={styles.outlookBadgeText}>{outlook.toUpperCase()}</AppText>
                </View>
              ) : null}
              {ranking.strategy_label ? (
                <View style={styles.strategyPill}>
                  <AppText style={styles.strategyPillText}>{ranking.strategy_label}</AppText>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {metrics.length > 0 ? (
        <View style={styles.metricsRow}>
          {metrics.map((metric) => {
            const percentile = percentileFromRank(metric.rank, leagueSize);
            return (
              <MetricCard
                key={metric.key}
                topic="team"
                label={metric.label}
                icon={metric.icon}
                value={metric.rank != null ? formatRank(metric.rank, metric.tied) : null}
                percentile={percentile}
                valueColor={percentile != null ? percentileColor(percentile, colors) : undefined}
                onPress={metric.tappable ? onOpenTeams : undefined}
              />
            );
          })}
        </View>
      ) : null}
      {showExplanations && ranking.archetype_explanation ? (
        <AppText style={styles.archetypeExplanation}>{ranking.archetype_explanation}</AppText>
      ) : null}
      {showExplanations && ranking.archetype_strengths.length > 0 ? (
        <ArchetypeDetailList label="Strengths" items={ranking.archetype_strengths} color={colors.success} />
      ) : null}
      {showExplanations && ranking.archetype_risks.length > 0 ? (
        <ArchetypeDetailList label="Risks" items={ranking.archetype_risks} color={colors.danger} />
      ) : null}
      {showExplanations && ranking.archetype_recommendations.length > 0 ? (
        <ArchetypeDetailList label="Recommendations" items={ranking.archetype_recommendations} color={colors.accent} />
      ) : null}
    </AnalyticsSection>
  );
}

function ArchetypeDetailList({ label, items, color }: { label: string; items: string[]; color: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.detailListGroup}>
      <AppText style={[styles.detailListLabel, { color }]}>{label}</AppText>
      {items.map((item, index) => (
        <AppText key={`${label}-${index}`} style={styles.detailListItem}>
          {'•'} {item}
        </AppText>
      ))}
    </View>
  );
}

/**
 * One roster row inside a position group's AnimatedCard — canonical
 * PlayerIdentityRow (league-wide rank as the leading slot chip, tier +
 * opportunity classification, injury pill) plus a trailing value column,
 * matching MyTeamScreen's LineupRow and PlayersScreen's PlayerRankRow
 * exactly rather than a third bespoke player-row layout (Magna Carta §19,
 * §47). `waiverInjuryDisplay` — already shared by Waivers and Players — is
 * reused here too since RankedPlayer only carries a raw `injury_status`
 * string, not the pre-resolved injury_label/ruled_out pair LineupPlayer has.
 */
function RosterPlayerRow({
  player,
  onPress,
  showDivider,
}: {
  player: RankedPlayer;
  onPress: () => void;
  showDivider: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injury = waiverInjuryDisplay(player.injury_status);
  return (
    <PressableScale accessibilityRole="button"
      style={[styles.compactRow, showDivider && styles.compactDivider]}
      onPress={onPress}
    >
      <View style={styles.compactIdentity}>
        <PlayerIdentityRow
          playerId={player.player_id}
          name={player.name}
          position={player.position}
          team={player.team}
          tier={player.tier}
          slot={player.overall_rank != null ? String(player.overall_rank) : null}
          opportunityLabel={player.opportunity_label}
          injuryLabel={injury.label}
          injuryTone={injury.tone}
          ruledOut={injury.ruledOut}
          nonInteractive="The whole row is a button that already opens the player"
          showDivider={false}
        />
      </View>
      <View style={styles.valueColumn}>
        <ValueStat value={player.score != null ? player.score : '—'} />
        <OverallRatingBadge rating={player.overall_rating} />
      </View>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  snapshotHeaderRow: { gap: spacing.xs, marginBottom: spacing.sm },
  recordLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
  outlookRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  outlookBadge: {
    alignSelf: 'flex-start',
  },
  outlookBadgeText: { fontSize: FS.caption, fontWeight: '700', color: colors.accent },
  strategyPill: {
  },
  strategyPillText: { fontSize: FS.caption, fontWeight: '700', color: colors.badgeText },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  archetypeExplanation: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    lineHeight: 20,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  detailListGroup: { gap: 2, marginTop: spacing.sm },
  detailListLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    letterSpacing: 0.1,
    marginBottom: 2,
  },
  detailListItem: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
  sectionLabel: {
    fontSize: FS.label,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.1,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  positionGroup: { marginBottom: spacing.md },
  hiddenNote: { fontSize: FS.bodySm, color: colors.textTertiary, marginTop: spacing.sm },
  positionLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.1,
    marginBottom: spacing.xs,
  },
  // One grouped surface per position (QB, RB, WR, ...) with a
  // PlayerIdentityRow per player and hairline dividers between them,
  // instead of a separately bordered/backgrounded card per player — see
  // Magna Carta §12 (card philosophy) and MyTeamScreen's Starters/Bench
  // groupCard, which established this exact grouped-card pattern first.
  groupCard: { padding: spacing.md, paddingVertical: spacing.xs },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  compactDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  compactIdentity: { flex: 1 },
  valueColumn: { alignItems: 'flex-end', marginLeft: spacing.sm, gap: 2 },
  error: { color: colors.danger, textAlign: 'center' },
  });
}
