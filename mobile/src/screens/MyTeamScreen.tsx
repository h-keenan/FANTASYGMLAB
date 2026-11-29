import { TERMS } from '../lib/terms';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import { Ionicons } from '@expo/vector-icons';
import AppText from '../components/AppText';
import NextSteps from '../components/NextSteps';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import AnimatedCard from '../components/AnimatedCard';
import ErrorState from '../components/ErrorState';
import FreshnessLabel from '../components/FreshnessLabel';
import EvaluationLensHeaderButton from '../components/EvaluationLensHeaderButton';
import GmStanceHeaderButton from '../components/GmStanceHeaderButton';
import LeagueSwitcherHeaderButton from '../components/LeagueSwitcherHeaderButton';
import PageFamilyTabs from '../components/PageFamilyTabs';
import GridBackground from '../components/GridBackground';
import CompactModule from '../components/CompactModule';
import { StatStripModule } from '../components/ModuleTemplates';
import StatusHeader from '../components/StatusHeader';
import { buildTeamStatusHeader, ordinalRank, rosterAttentionItems } from '../lib/statusHeader';
import { isActionableLineupIssue, leftGame } from '../lib/lineupLock';
import PositionBadge from '../components/PositionBadge';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import PlayerAccordionRow, { usePlayerAccordion } from '../components/PlayerAccordionRow';
import { badgeFromInjury } from '../lib/playerBadges';
import { SkeletonCard, SkeletonRows } from '../components/Skeleton';
import SegmentedTabBar from '../components/SegmentedTabBar';
import { TeamArchetypeRead, hasArchetypeRead } from '../components/TeamAnalysisPanel';
import ToneBadge from '../components/ToneBadge';
import { waiverInjuryDisplay } from '../components/WaiverRecommendationCard';
import ValuesCredit from '../components/ValuesCredit';
import { buildRosterBasis } from '../lib/rosterBasis';
import { api, type KeeperPlayerInfo, type KeepersResponse, type LineupPlayer, type TeamRanking } from '../lib/api';
import { buildRosterComposition, buildTeamAnalysisRows, type CompositionSegment, type TeamAnalysisRow } from '../lib/myTeamAnalysis';
import { toUserErrorMessage } from '../lib/errorMessages';
import { isByeOnlyLabel, lineupStatusLabel, openSlotsMessage } from '../lib/lineupAvailability';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, percentileFromRank, rankFill, winShare } from '../lib/percentile';
import { queryKeys } from '../lib/queryKeys';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { spacing, type ThemeColors } from '../theme';
import { openInsight } from '../lib/insightNav';
import type { InsightKey } from '../lib/insightLinks';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { playerSurname } from '../lib/playerNameDisplay';
import { Collapse } from '../components/Presence';
import { TodayRooms } from '../components/TodayGlance';
import LeagueTypeControl from '../components/LeagueTypeControl';
import { buildTeamStatusPositions } from '../lib/teamStatus';
import { todayRoomChips } from '../lib/todayView';

type Props = NativeStackScreenProps<RootStackParamList, 'MyTeam'>;

const ROSTER_TAB_ICON = { starters: 'roster', roster: 'roster', bench: 'bench', ir: 'injury', taxi: 'taxi', idp: 'team' } as const;

const NO_LEAGUE_REASONS = new Set([
  'no_sleeper_username_linked',
  'sleeper_user_not_found',
  'not_a_member_of_league',
]);

function reasonMessage(reason: string): string | null {
  if (NO_LEAGUE_REASONS.has(reason)) {
    return "Link your Sleeper account and join this league from Home to see your lineup.";
  }
  if (reason === 'empty_roster') {
    return "Your roster in this league looks empty.";
  }
  if (reason === 'no_player_data') {
    return "Player data isn't available right now. Try again in a bit.";
  }
  return null;
}

function toRankedPlayer(player: LineupPlayer) {
  return {
    player_id: player.player_id,
    name: player.name,
    position: player.position,
    team: player.team,
    age: player.age,
    status: player.status,
    injury_status: player.injury_status,
    tier: player.tier,
    score: player.score,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: player.opportunity_label,
  };
}

type RosterTabKey = 'starters' | 'bench' | 'ir' | 'taxi' | 'idp';

const ANALYSIS_TONE_COLOR = (tone: TeamAnalysisRow['tone'], colors: ThemeColors): string =>
  tone === 'success'
    ? colors.success
    : tone === 'warning'
      ? colors.premium
      : tone === 'danger'
        ? colors.danger
        : colors.accent;

/** Four-segment room-strength meter fill, from the row's tone (mirrors web-next's RoomMeter). */
const ANALYSIS_TONE_LEVEL: Record<TeamAnalysisRow['tone'], number> = { success: 4, information: 3, warning: 2, danger: 1 };

export default function MyTeamScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const accordion = usePlayerAccordion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  const [rosterTab, setRosterTab] = useState<RosterTabKey>('starters');
  const queryClient = useQueryClient();
  // Gates the queries below until the persisted AsyncStorage cache has
  // finished hydrating back into the in-memory QueryClient.
  const isRestoring = useIsRestoring();

  const myTeamQuery = useQuery({
    queryKey: queryKeys.myTeam(leagueId),
    queryFn: () => api.getLeagueMyTeam(leagueId),
    enabled: !isRestoring,
  });
  // Best-effort enrichment (Team Snapshot's rank/archetype); shares the cache
  // entry Dashboard and Teams use.
  const teamRankingsQuery = useQuery({
    queryKey: queryKeys.teamRankings(leagueId),
    queryFn: () => api.getLeagueTeamRankings(leagueId),
    enabled: !isRestoring,
  });
  // Best-effort: per-position room statuses for Team Analysis.
  const needsQuery = useQuery({
    queryKey: queryKeys.myTeamNeeds(leagueId),
    queryFn: () => api.getLeagueMyTeamNeeds(leagueId),
    enabled: !isRestoring,
  });
  // Best-effort: only keeper leagues return tags/candidates.
  // League settings (moved here from Today's More): the league-type override.
  const guillotineQuery = useQuery({
    queryKey: queryKeys.guillotine(leagueId),
    queryFn: () => api.getLeagueGuillotine(leagueId),
    enabled: !isRestoring,
  });
  const roomChips = useMemo(() => todayRoomChips(buildTeamStatusPositions(needsQuery.data?.ok ? needsQuery.data : null)), [needsQuery.data]);
  const keepersQuery = useQuery({
    queryKey: queryKeys.keepers(leagueId),
    queryFn: () => api.getLeagueKeepers(leagueId),
    enabled: !isRestoring,
  });
  const keepers = keepersQuery.data?.is_keeper_league ? keepersQuery.data : null;

  useScreenHeaderTitle(navigation, 'My Team', leagueName);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtonRow}>
          <LeagueSwitcherHeaderButton leagueId={leagueId} leagueName={leagueName} />
          <EvaluationLensHeaderButton leagueId={leagueId} />
          <GmStanceHeaderButton leagueId={leagueId} />
        </View>
      ),
    });
  }, [navigation, leagueId, styles]);

  // Re-check on regaining focus; cached data stays on screen throughout.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myTeam(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teamRankings(leagueId) });
    }, [queryClient, leagueId]),
  );

  const myTeamData = myTeamQuery.data;
  // Best ball: Sleeper sets the lineup itself, so the suggested
  // starters/bench split is one roster list (suggested slot labels stripped).
  const bestBall = myTeamData?.best_ball === true;
  const rawStarters = useMemo<LineupPlayer[]>(() => myTeamData?.starters ?? [], [myTeamData]);
  const rawBench = useMemo<LineupPlayer[]>(() => myTeamData?.bench ?? [], [myTeamData]);
  // One roster basis for web and app (lib/rosterBasis.ts): position-ordered bench, and the best-ball single roster list.
  const basis = useMemo(() => buildRosterBasis(rawStarters, rawBench, bestBall), [rawStarters, rawBench, bestBall]);
  const starters: LineupPlayer[] = bestBall ? basis.activeBench : basis.starters;
  const activeBench: LineupPlayer[] = bestBall ? [] : basis.activeBench;
  const { irBench, taxiBench } = basis;
  const notice = myTeamData?.reason ? reasonMessage(myTeamData.reason) : null;
  const leagueSize = teamRankingsQuery.data?.teams.length ?? 0;
  const myTeam: TeamRanking | null = myTeamData?.roster_id
    ? teamRankingsQuery.data?.teams.find((team) => team.roster_id === myTeamData.roster_id) ?? null
    : null;

  const loading = isRestoring || myTeamQuery.isPending;
  const error =
    myTeamQuery.isError && !myTeamData
      ? toUserErrorMessage(myTeamQuery.error, 'Failed to load your lineup.')
      : null;

  const startersValue = useMemo(() => rawStarters.reduce((sum, p) => sum + (p.score ?? 0), 0), [rawStarters]);
  const teamValue = useMemo(
    () => startersValue + rawBench.reduce((sum, p) => sum + (p.score ?? 0), 0),
    [startersValue, rawBench],
  );

  const analysisRows = useMemo(
    () => (needsQuery.data?.ok ? buildTeamAnalysisRows(needsQuery.data) : []),
    [needsQuery.data],
  );

  const composition = buildRosterComposition(
        bestBall
          ? [
              { key: 'roster', label: 'Roster', players: starters },
              { key: 'ir', label: 'IR', players: irBench },
              { key: 'taxi', label: 'Taxi', players: taxiBench },
            ]
          : [
              { key: 'starters', label: 'Starters', players: starters },
              { key: 'bench', label: 'Bench', players: activeBench },
              { key: 'ir', label: 'IR', players: irBench },
              { key: 'taxi', label: 'Taxi', players: taxiBench },
            ],
  );

  const goToPlayer = useCallback(
    (player: LineupPlayer) => {
      openQuickView(toRankedPlayer(player), { leagueId, leagueName });
    },
    [navigation, leagueId, leagueName],
  );

  if (loading) {
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        >
          <SkeletonCard rows={4} />
          <SkeletonCard rows={4} />
          <AnimatedCard style={styles.skeletonList}>
            <SkeletonRows count={7} />
          </AnimatedCard>
          <SkeletonCard rows={2} />
        </ScrollView>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <ErrorState title="Couldn't load My Team" message={error} onRetry={() => void myTeamQuery.refetch()} />
      </View>
    );
  }

  if (notice) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <AppText style={styles.notice}>{notice}</AppText>
      </View>
    );
  }

  const rosterTabs: { key: RosterTabKey; label: string; players: LineupPlayer[] }[] = bestBall
    ? [{ key: 'starters', label: 'Roster', players: starters }]
    : [
        { key: 'starters', label: 'Starters', players: starters },
        { key: 'bench', label: 'Bench', players: activeBench },
      ];
  if (irBench.length > 0) rosterTabs.push({ key: 'ir', label: 'IR', players: irBench });
  if (taxiBench.length > 0) rosterTabs.push({ key: 'taxi', label: 'Taxi', players: taxiBench });
  // IDP leagues only: rostered defenders (model value); absent otherwise.
  const idpRoster = myTeamData?.idp_players ?? [];
  if (idpRoster.length > 0) rosterTabs.push({ key: 'idp', label: 'IDP', players: idpRoster });

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
        <PageFamilyTabs family="team" active="roster" leagueId={leagueId} leagueName={leagueName} padded={false} />
        {myTeamData?.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={myTeamData.sleeper_data_as_of} /> : null}

        <TeamHero
          team={myTeam}
          leagueSize={leagueSize}
          teamValue={teamValue}
          startersValue={bestBall ? 0 : startersValue}
          starters={starters}
          openSlotCount={bestBall ? 0 : (myTeamData?.open_slots ?? []).length}
          bestBall={bestBall}
          onOpenLineup={() => navigation.navigate('Matchup', { leagueId, leagueName })}
        />
        <TeamSnapshotModule team={myTeam} leagueSize={leagueSize} open={(key) => openInsight(navigation.navigate as never, key, leagueId, leagueName)} />
        {/* Position rooms (moved here from Today): one chip per room, opening into a meter bar each. */}
        <TodayRooms chips={roomChips} onOpenTrades={() => navigation.navigate('Trades', { leagueId, leagueName })} />
        {analysisRows.length > 0 ? (
          <CompactModule
            id="team.analysis"
            title="Team analysis"
            icon="analyzer"
            tone="accent"
            parts={[
              ...analysisRows.slice(0, 4).map((row) => ({
                key: row.position,
                text: `${row.position} ${row.status}`,
                tone: row.tone === 'success' ? ('success' as const) : row.tone === 'danger' ? ('danger' as const) : row.tone === 'warning' ? ('warning' as const) : undefined,
              })),
            ]}
          >
            <TeamAnalysisRows rows={analysisRows} />
            {needsQuery.data && needsQuery.data.weaknesses.length > 0 ? (
              <NextSteps title="Act on a need" steps={['waivers', 'trade-hub']} leagueId={leagueId} leagueName={leagueName} />
            ) : null}
          </CompactModule>
        ) : null}

        {bestBall && myTeamData?.lineup_advice_message ? (
          <AppText style={styles.bestBallNote}>{myTeamData.lineup_advice_message}</AppText>
        ) : null}
        {/* The roster as sections, not tabs: each group reads collapsed ("9 players · Value 6,120 · Gibbs, Chase"). */}
        {rosterTabs.map((tab, index) => {
          const names = tab.players.slice(0, 3).map((p) => playerSurname(p.name || '')).filter(Boolean);
          const total = tab.players.reduce((sum, p) => sum + (p.score ?? 0), 0);
          const emptyText = tab.key === 'starters' ? 'No suggested starters yet.' : 'Nobody here yet.';
          return (
            <CompactModule
              key={`${tab.key}-${rosterTab === tab.key ? 'focus' : 'idle'}`}
              id={`team.roster.${tab.key}`}
              title={tab.label}
              icon={ROSTER_TAB_ICON[tab.key as keyof typeof ROSTER_TAB_ICON] ?? 'team'}
              value={tab.players.length > 0 ? String(tab.players.length) : undefined}
              tone={tab.key === 'ir' ? 'warning' : tab.key === 'starters' ? 'accent' : 'muted'}
              persist={false}
              defaultOpen={index === 0 || rosterTab === tab.key}
              parts={
                tab.players.length === 0
                  ? [{ key: 'count', text: emptyText, tone: 'muted' as const }]
                  : [total > 0 ? { key: 'value', text: `Value ${Math.round(total).toLocaleString()}` } : null, names.length > 0 ? { key: 'names', text: names.join(', ') } : null]
              }
            >
              {tab.key === 'starters' && !bestBall && openSlotsMessage(myTeamData?.open_slots) ? (
                <AppText style={[styles.disclaimer, { color: colors.premium }]}>{openSlotsMessage(myTeamData?.open_slots)}</AppText>
              ) : null}
              {tab.players.length === 0 ? (
                <AppText style={styles.rosterEmpty}>{emptyText}</AppText>
              ) : (
                <AnimatedCard style={styles.groupCard}>
                  {tab.players.map((player, i) => (
                    <LineupRow
                      key={player.player_id}
                      player={player}
                      keeper={keepers?.players?.[player.player_id]}
                      showDivider={i < tab.players.length - 1}
                      onPress={() => goToPlayer(player)}
                      muted={tab.key !== 'starters'}
                      open={accordion.isOpen(player.player_id)}
                      onToggle={() => accordion.toggle(player.player_id)}
                    />
                  ))}
                </AnimatedCard>
              )}
            </CompactModule>
          );
        })}
        <KeeperCandidatesSection keepers={keepers} leagueId={leagueId} />

        {composition.length > 0 ? (
          <CompactModule
            id="team.composition"
            title="Roster composition"
            icon="exposure"
            tone="muted"
            value={composition.length > 0 ? `${composition[0].label} ${composition[0].percent}%` : undefined}
            parts={composition.map((segment) => ({ key: segment.key, text: `${segment.label} ${segment.percent}%` }))}
          >
            <RosterCompositionBar segments={composition} />
          </CompactModule>
        ) : null}
        {guillotineQuery.data?.ok && guillotineQuery.data.league_type_override !== undefined ? (
          <CompactModule id="team.league-settings" title="League settings" icon="settings" tone="muted" testID="league-settings" parts={[{ key: 'type', text: 'League type' }]}>
            <LeagueTypeControl leagueId={leagueId} data={guillotineQuery.data} onChanged={() => void queryClient.invalidateQueries({ queryKey: queryKeys.guillotine(leagueId) })} />
          </CompactModule>
        ) : null}
        <ValuesCredit freshness={['values', 'injuries']} />
      </ScrollView>
    </View>
  );
}

/**
 * The status header (twin of web MyTeamContent): ring = how high the roster's value sits in the league, Team Value in
 * the headline (or the roster hole), holes / injuries as mini stats, the starters who cannot play as player rows,
 * archetype as the badge. A best-ball roster has no lineup to fix, so no holes or rows.
 */
function TeamHero({
  team,
  leagueSize,
  teamValue,
  startersValue,
  starters,
  openSlotCount,
  bestBall,
  onOpenLineup,
}: {
  team: TeamRanking | null;
  leagueSize: number;
  teamValue: number;
  startersValue: number;
  starters: LineupPlayer[];
  openSlotCount: number;
  bestBall: boolean;
  onOpenLineup: () => void;
}) {
  const { colors } = useThemeMode();
  // A percentile against a tiny league ("0th percentile of 2 teams") says nothing: show it only with enough teams (web twin: MyTeamContent).
  const valuePercentile = team && leagueSize >= 4 ? percentileFromRank(team.power_rank, leagueSize) : null;
  const outlook = team ? team.archetype_label || team.strategy_label : null;
  const context = [
    valuePercentile != null && team ? `${ordinalRank(team.power_rank ?? 0)} of ${leagueSize} teams` : null,
    startersValue > 0 ? `Starters ${Math.round(startersValue).toLocaleString()}` : null,
  ]
    .filter(Boolean)
    .join(' \u00b7 ');
  const model = buildTeamStatusHeader({
    teamValue: teamValue > 0 ? Math.round(teamValue).toLocaleString() : '\u2014',
    valuePercentile,
    valueRank: team?.power_rank ?? null,
    leagueSize: leagueSize > 0 ? leagueSize : null,
    context: context || null,
    openSlots: openSlotCount,
    flaggedStarters: bestBall ? 0 : starters.filter((p) => isActionableLineupIssue(p)).length,
    injuredStarters: bestBall ? 0 : starters.filter((p) => p.injury_label && p.injury_label.trim()).length,
    leftGameNames: bestBall ? [] : starters.filter((p) => leftGame(p) && p.name).map((p) => playerSurname(p.name as string)),
    attention: bestBall ? [] : rosterAttentionItems(starters, 3, 'Matchup'),
    hrefs: { lineup: 'Matchup' },
  });
  return (
    <StatusHeader
      model={model}
      badge={outlook ? <ToneBadge solid label={outlook} color={colors.accent} textColor={colors.onAccent} /> : undefined}
      onOpen={() => onOpenLineup()}
      testID="team-hero"
    />
  );
}

/** The six rank tiles as a StatStripModule: collapsed "Record 3-5 · This season #3 · Long term #5 · Starters #2". */
function TeamSnapshotModule({ team, open, leagueSize }: { team: TeamRanking | null; open: (key: InsightKey) => () => void; leagueSize: number }) {
  const copy = useExperienceCopy();
  const record = team ? `${team.wins ?? 0}-${team.losses ?? 0}${team.ties ? `-${team.ties}` : ''}` : '—';
  const rank = (value: number | null | undefined, tied: boolean | undefined) => (value != null ? formatRank(value, Boolean(tied)) : '—');
  return (
    <StatStripModule
      id="team.snapshot"
      title="Team Snapshot"
      items={[
        { label: 'Record', icon: 'ribbon-outline', value: record, fill: team ? winShare(team.wins, team.losses, team.ties) : null, onPress: open('record') },
        { label: TERMS.thisSeason, icon: 'flash-outline', value: rank(team?.power_rank, team?.power_rank_tied), fill: rankFill(team?.power_rank, leagueSize), onPress: open('power') },
        { label: TERMS.longTerm, icon: 'star-outline', value: rank(team?.franchise_rank, team?.franchise_rank_tied), fill: rankFill(team?.franchise_rank, leagueSize), onPress: open('franchise') },
        ...(team?.draft_capital_rank != null
          ? [{ label: 'Draft Capital', icon: 'file-tray-stacked-outline' as const, value: rank(team.draft_capital_rank, team.draft_capital_rank_tied), fill: rankFill(team.draft_capital_rank, leagueSize), onPress: open('draft_capital') }]
          : []),
        { label: 'Starter Strength', icon: 'american-football-outline', value: rank(team?.starter_rank, team?.starter_rank_tied), fill: rankFill(team?.starter_rank, leagueSize), onPress: open('starter') },
        { label: 'Bench Strength', icon: 'people-outline', value: rank(team?.bench_rank, team?.bench_rank_tied), fill: rankFill(team?.bench_rank, leagueSize), onPress: open('bench') },
      ]}
      footer={team && hasArchetypeRead(team) ? <TeamArchetypeRead team={team} onOpenAge={open('age')} /> : undefined}
      info={{
        lines: [copy.help('myTeamIntro'), copy.help('myTeamValueTiers')],
        glossary: ['powerRank', 'franchiseRank', 'starterStrength', 'benchStrength', 'averageAge', 'draftPicks', 'pqv', 'superflex', 'tep'],
      }}
    />
  );
}

/** One row per position room; tap to expand the full sentence. */
function TeamAnalysisRows({ rows }: { rows: TeamAnalysisRow[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <AnimatedCard style={styles.groupCard}>
      {rows.map((row, index) => {
        const isOpen = open === row.position;
        return (
          <View key={row.position} style={index < rows.length - 1 ? styles.compactDivider : undefined}>
            <PressableScale
              style={styles.analysisRow}
              onPress={() => setOpen(isOpen ? null : row.position)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
            >
              <PositionBadge position={row.position} />
              <View style={styles.analysisStatus}>
                <ToneBadge label={row.status} color={ANALYSIS_TONE_COLOR(row.tone, colors)} />
                <View style={styles.roomMeter} accessible accessibilityLabel={`${row.position} room strength ${ANALYSIS_TONE_LEVEL[row.tone]} of 4`}>
                  {[1, 2, 3, 4].map((i) => (
                    <View
                      key={i}
                      style={[
                        styles.roomMeterSegment,
                        { backgroundColor: i <= ANALYSIS_TONE_LEVEL[row.tone] ? ANALYSIS_TONE_COLOR(row.tone, colors) : colors.border },
                      ]}
                    />
                  ))}
                </View>
              </View>
              <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textTertiary} />
            </PressableScale>
            <Collapse open={isOpen}>
              <AppText style={styles.analysisBody}>{row.body}</AppText>
            </Collapse>
          </View>
        );
      })}
    </AnimatedCard>
  );
}

function RosterCompositionBar({ segments }: { segments: CompositionSegment[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const colorFor = (key: string) =>
    key === 'bench' ? colors.textSecondary : key === 'ir' ? colors.danger : key === 'taxi' ? colors.premium : colors.accent;
  return (
    <AnimatedCard>
      <View
        style={styles.compBar}
        accessible
        accessibilityLabel={segments.map((s) => `${s.label} ${s.percent}%`).join(', ')}
      >
        {segments.map((segment) => (
          <View key={segment.key} style={{ width: `${segment.percent}%`, backgroundColor: colorFor(segment.key) }} />
        ))}
      </View>
      <View style={styles.compLegend}>
        {segments.map((segment) => (
          <View key={segment.key} style={styles.compLegendItem}>
            <View style={[styles.compDot, { backgroundColor: colorFor(segment.key) }]} />
            <AppText style={styles.compLegendText}>{segment.label}</AppText>
            <AppText style={styles.compLegendPct}>{`${segment.percent}%`}</AppText>
          </View>
        ))}
      </View>
    </AnimatedCard>
  );
}

/**
 * One roster row — canonical PlayerIdentityRow for identity plus a trailing
 * Value/OVR column, matching TeamRosterScreen's RosterPlayerRow exactly
 * (Magna Carta §19, §47) rather than a third bespoke player-row layout.
 *
 * Injury severity: `injury_label`/`ruled_out` stay server-resolved (IR/PUP
 * arrives on `status` with `injury_status` blank — see LineupPlayer's own
 * doc comment — and `ruled_out` already encodes the roster-context nuance
 * of "kept as a starter because nothing else was available"), but the
 * risk-vs-watch *tone* is derived the same way Waivers/Players/GmTargets/
 * TeamRoster already derive it (`waiverInjuryDisplay`) instead of always
 * defaulting to the harsher 'risk' red. Brief §12 asks specifically whether
 * an injury pill and a red-toned tier badge (IMPACT STARTER) could read as
 * the same thing: PlayerIdentityRow's TierBadge is a bordered, translucent
 * chip in the meta row and the injury pill is a borderless solid chip in
 * the name row (different shape, different row — and, since the
 * color-system audit's 2026-10-03 playerTier follow-up re-hued
 * `impact_starter` off the danger-red lane entirely, now a different hue
 * too: F06233/AE3013 copper vs FF4D4D/D92D2D red dark/light, see
 * playerTier.ts) so they were already visually distinct even before that
 * fix; the real gap here was "Questionable" always rendering in the same
 * red family as a genuine Out/IR status instead of the calmer amber
 * `watch` tone the semantic color system calls for. MatchupScreen's
 * lineup rows share this exact LineupPlayer shape and have the identical
 * gap — worth the same fix there in a follow-up pass.
 */
function LineupRow({
  player,
  onPress,
  showDivider,
  muted = false,
  keeper,
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
  keeper?: KeeperPlayerInfo;
  player: LineupPlayer;
  onPress: () => void;
  showDivider: boolean;
  muted?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // A bye-week player (benched by the server's weekly lineup) shows a
  // "Bye" pill in the calmer watch tone; a real injury label always wins.
  // A team defense has no player record behind it: not tappable.
  const isTeamDefense = (player.position ?? '').toUpperCase() === 'DEF';
  const statusLabel = lineupStatusLabel(player);
  const kind = badgeFromInjury(statusLabel) ?? (statusLabel === 'Bye' ? 'bye' : null);
  const slotLabel = !player.slot || player.slot === 'BENCH' ? player.position : player.slot;
  const surplus =
    keeper?.surplus != null && keeper.cost_round != null
      ? `${keeper.kept_round ? 'R' : '~R'}${keeper.cost_round} ${keeper.surplus > 0 ? '+' : ''}${keeper.surplus}`
      : null;
  // The shared inline-accordion player row (compact two-line row; swells into a tile; one open at a time).
  return (
    <PlayerAccordionRow
      player={{ id: isTeamDefense ? null : player.player_id, name: player.name ?? 'Player', position: player.position, team: player.team, age: player.age, tier: player.tier }}
      mode="desk"
      value={player.score ?? null}
      ovr={isTeamDefense ? null : player.overall_rating}
      positionLabel={slotLabel}
      badges={kind ? [{ kind, detail: statusLabel }] : []}
      open={open}
      onToggle={onToggle}
      onOpenProfile={isTeamDefense ? undefined : onPress}
      testID={muted ? 'roster-row-muted' : 'roster-row'}
    >
      {keeper?.is_keeper || surplus ? (
        <View style={styles.keeperLine}>
          {keeper?.is_keeper ? <ToneBadge label="Keeper" color={colors.accent} /> : null}
          {surplus ? <AppText style={styles.valueLabel}>{surplus}</AppText> : null}
        </View>
      ) : null}
    </PlayerAccordionRow>
  );
}

const KEEPER_BASIS_LABEL: Record<string, string> = {
  league_setting: 'from the league setting',
  previous_draft: "from last year's draft keepers",
  declared_keepers: 'from your declared keepers',
};

/** Keep-or-cut candidates ranked by estimated surplus (keeper leagues only). */
function KeeperCandidatesSection({ keepers, leagueId }: { keepers: KeepersResponse | null; leagueId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const queryClient = useQueryClient();
  const onPenalty = useCallback(
    (key: string) => {
      const penalty = Number(key);
      queryClient.setQueryData<KeepersResponse>(queryKeys.keepers(leagueId), (prev) =>
        prev ? { ...prev, round_penalty: penalty } : prev,
      );
      const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.keepers(leagueId) });
      api.setKeeperRoundPenalty(leagueId, penalty).then(refresh).catch(refresh);
    },
    [leagueId, queryClient],
  );
  const candidates = keepers?.candidates ?? [];
  if (!keepers || candidates.length === 0) return null;
  return (
    <CompactModule
      id="team.keepers"
      title="Keeper candidates"
      icon="awards"
      tone="success"
      value={String(candidates.length)}
      parts={[
        keepers.keep_count != null ? { key: 'keep', text: `Keep up to ${keepers.keep_count}` } : null,
        (keepers.recommended_ids?.length ?? 0) > 0 ? { key: 'rec', text: `${keepers.recommended_ids?.length} recommended` } : { key: 'cands', text: `${candidates.length} candidates` },
      ]}
    >
      <AppText style={styles.disclaimer}>
        {`Keep up to ${keepers.keep_count} ${KEEPER_BASIS_LABEL[keepers.keep_count_basis ?? ''] ?? ''}. Rounds and surplus are estimates.`}
      </AppText>
      <AppText style={styles.disclaimer}>Round penalty</AppText>
      <SegmentedTabBar
        options={['0', '1', '2', '3'].map((n) => ({ key: n, label: n }))}
        active={String(keepers.round_penalty ?? 0)}
        onChange={onPenalty}
      />
      <AnimatedCard style={styles.groupCard}>
        {candidates.map((c, index) => (
          <View
            key={c.player_id}
            style={[styles.compactRow, index < candidates.length - 1 && styles.compactDivider]}
          >
            <View style={styles.compactIdentity}>
              <PlayerIdentityRow
                playerId={c.player_id}
                name={c.name}
                position={c.position}
                team={c.team}
                slot={c.reason}
                showDivider={false}
              />
            </View>
            {keepers.recommended_ids?.includes(c.player_id) ? (
              <ToneBadge label="Keep" color={colors.success} />
            ) : null}
          </View>
        ))}
      </AnimatedCard>
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
  tabBar: { marginBottom: spacing.md },
  skeletonList: { padding: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm },
  analysisRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  analysisStatus: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 6 },
  roomMeter: { flexDirection: 'row', gap: 4, width: '100%', maxWidth: 144 },
  roomMeterSegment: { flex: 1, height: 6, borderRadius: 3 },
  analysisBody: { fontSize: 14.5, color: colors.textSecondary, lineHeight: 20, paddingBottom: spacing.sm },
  analysisNotes: { marginTop: spacing.sm },
  compBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', marginBottom: spacing.md },
  compLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  compLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compDot: { width: 8, height: 8, borderRadius: 4 },
  compLegendText: { fontSize: 13.5, color: colors.textSecondary },
  compLegendPct: { fontSize: 13.5, fontWeight: '800', color: colors.textPrimary },
  rosterEmpty: { fontSize: 14.5, color: colors.textTertiary, paddingVertical: spacing.md },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  disclaimer: { fontSize: 13.5, color: colors.textTertiary, lineHeight: 19, marginBottom: spacing.md },
  analyticsHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  analyticsRingWrap: { alignItems: 'center' },
  analyticsRingCaption: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.5,
    marginTop: spacing.xs,
  },
  analyticsTeamAvatar: { borderWidth: 2, borderColor: colors.accent },
  analyticsHeaderText: { flex: 1, gap: spacing.xs },
  // Solid cyan fill + near-black text, matching coridian_'s concept mockup
  // exactly (a translucent accentMuted chip with cyan text read as a plain
  // outline pill there, not the bold filled badge the concept shows) — same
  // solid-accent-pill pattern LeagueDetailScreen's "YOU" badge already uses
  // (Magna Carta §3: cyan = GM intelligence/analytical emphasis, at its
  // strongest here since the archetype label is this card's headline call-out).
  outlookBadge: { alignSelf: 'flex-start' },
  analyticsRankLine: { fontSize: 14.5, color: colors.textSecondary },
  analyticsMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  // Forces exactly three tiles into one compact row (concept mockup) instead
  // of MetricCard's default `minWidth: '46%'`, which is tuned for a 2-up
  // grid and would wrap a 3rd tile onto its own oversized row here.
  analyticsMetricTile: { flexBasis: 0, flexGrow: 1, minWidth: 0, paddingHorizontal: spacing.sm },
  sectionTotal: { fontSize: 12.5, fontWeight: '700', color: colors.accent, letterSpacing: 0.4 },
  headerLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  // One grouped surface per lineup section (Starters, Bench) with a
  // PlayerIdentityRow per player and hairline dividers between them,
  // instead of a separately bordered/backgrounded card per player — see
  // Magna Carta §12 (card philosophy) and MatchupScreen's StarterSection,
  // which established this exact grouped-card pattern first.
  groupCard: { padding: spacing.md, paddingVertical: spacing.xs },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  compactDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  compactIdentity: { flex: 1 },
  keeperLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valueLabel: { fontSize: 12, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.4 },
  linkRowText: { fontSize: 14.5, fontWeight: '700', color: colors.accent },
  notice: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  bestBallNote: { color: colors.textSecondary, lineHeight: 20, marginBottom: spacing.md },
  error: { color: colors.danger, textAlign: 'center' },
  });
}
