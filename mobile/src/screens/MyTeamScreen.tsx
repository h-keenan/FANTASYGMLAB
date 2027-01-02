import { TERMS } from '../lib/terms';
import { withAlpha } from '../lib/tradeSideLabels';
import { myTeamNotShownLine } from '../lib/myTeamNotShown';
import NotReadyState from '../components/NotReadyState';
import { myTeamReasonMessage } from '../lib/notReadyPages';
import { useValuationLens } from '../context/ValuationLensContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import AfterFirstPaint from '../components/AfterFirstPaint';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import { shouldRefetchOnFocus } from '../lib/focusRefetch';
import { STALE_TIME_MS } from '../lib/queryClient';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { SettleReveal } from '../components/SettleGate';
import { useSettleGate } from '../lib/useSettle';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import AnimatedCard from '../components/AnimatedCard';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import ErrorState from '../components/ErrorState';
import FreshnessLabel from '../components/FreshnessLabel';
import PageFamilyTabs from '../components/PageFamilyTabs';
import GridBackground from '../components/GridBackground';
import { isActionableLineupIssue } from '../lib/lineupLock';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import { SkeletonCard, SkeletonRows } from '../components/Skeleton';
import SegmentedTabBar from '../components/SegmentedTabBar';
import { TeamArchetypeRead, hasArchetypeRead } from '../components/TeamAnalysisPanel';
import ToneBadge from '../components/ToneBadge';
import ValuesCredit from '../components/ValuesCredit';
import { buildRosterBasis } from '../lib/rosterBasis';
import { api, type KeepersResponse, type LineupPlayer, type TeamRanking } from '../lib/api';
import { buildRosterComposition, buildTeamAnalysisRows } from '../lib/myTeamAnalysis';
import { buildStrengthTiles, valueSplitLine } from '../lib/myTeamCompact';
import { buildRoomStrength } from '../lib/myTeamRooms';
import { PositionStrength, RankBarsModule, RoomStrength, ValueSplit } from '../components/MyTeamCompact';
import { RosterSection, TeamHero } from '../components/MyTeamRoster';
import SectionHeading from '../components/SectionHeading';
import { HeroEnter } from '../components/Enter';
import { LargeTitle } from '../components/TitleKit';
import InfoMark from '../components/InfoMark';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { myTeamHelpLines } from '../lib/beginnerScreenHelp';
import { espnRouteSupported, importedPlatformLabel, isEspnLeagueId, leagueServes } from '../lib/leaguePlatform';
import { BENCH_SHOWN, MY_TEAM_COPY, STARTERS_SHOWN, heroPrimaryAction, isOffseasonNeed, tradeIdeasLabel } from '../lib/myTeamView';
import { ExpandRow, ExpandRowGroup } from '../components/ExpandRow';
import Button from '../components/Button';
import { toUserErrorMessage } from '../lib/errorMessages';
import { openSlotsMessage } from '../lib/lineupAvailability';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, rankFill } from '../lib/percentile';
import { queryKeys } from '../lib/queryKeys';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, TITLE_BLOCK_GAP, type ThemeColors, FS } from '../theme';
import { openInsight } from '../lib/insightNav';
import type { InsightKey } from '../lib/insightLinks';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useFooterScrollHandler } from '../lib/footerScrollUI';
import Animated from 'react-native-reanimated';

type Props = NativeStackScreenProps<RootStackParamList, 'MyTeam'>;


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

export default function MyTeamScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  // Tapping the open Team tab in the footer scrolls to the top (after popping the tab's stack to this page).
  const scrollRef = useRef<ScrollView>(null) as React.RefObject<ScrollView>;
  const footerScroll = useFooterScrollHandler(); // hide/show of the footer decided on the UI thread
  useScrollToTop(scrollRef);
  const { colors } = useThemeMode();
  // An old link to the Needs view (`tab: 'needs'`) scrolls to the Needs section under the roster once it has been laid out.
  const [needsY, setNeedsY] = useState<number | null>(null);
  const wantsNeeds = (route.params as { tab?: string }).tab === 'needs';
  useEffect(() => {
    if (wantsNeeds && needsY !== null) scrollRef.current?.scrollTo({ y: Math.max(0, needsY - 8), animated: true });
  }, [wantsNeeds, needsY]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  const queryClient = useQueryClient();
  // Gates the queries below until the persisted AsyncStorage cache has
  // finished hydrating back into the in-memory QueryClient.
  const isRestoringCache = useIsRestoring();
  // The league's valuation lens: every read here sends it and carries it in its cache key, and none starts until it is known (no Dynasty flash in a redraft league).
  const { lens, lensReady } = useValuationLens(leagueId);
  const isRestoring = isRestoringCache || !lensReady;

  const myTeamQuery = useQuery({
    queryKey: queryKeys.myTeam(leagueId, lens),
    queryFn: () => api.getLeagueMyTeam(leagueId, { lens }),
    enabled: !isRestoring,
  });
  // Best-effort enrichment (Team Snapshot's rank/archetype); shares the cache
  // entry Dashboard and Teams use.
  const teamRankingsQuery = useQuery({
    queryKey: queryKeys.teamRankings(leagueId, lens),
    queryFn: () => api.getLeagueTeamRankings(leagueId, { lens }),
    enabled: !isRestoring,
  });
  // Best-effort: per-position room statuses for the position tiles.
  const needsQuery = useQuery({
    queryKey: queryKeys.myTeamNeeds(leagueId, lens),
    queryFn: () => api.getLeagueMyTeamNeeds(leagueId, { lens }),
    enabled: !isRestoring,
  });
  // Best-effort: only keeper leagues return tags/candidates.
  // League settings (moved here from Today's More): the league-type override.
  const guillotineQuery = useQuery({
    queryKey: queryKeys.guillotine(leagueId, lens),
    queryFn: () => api.getLeagueGuillotine(leagueId, { lens }),
    enabled: !isRestoring && leagueServes(leagueId, '/guillotine'),
  });
  const keepersQuery = useQuery({
    queryKey: queryKeys.keepers(leagueId, lens),
    queryFn: () => api.getLeagueKeepers(leagueId, { lens }),
    enabled: !isRestoring && leagueServes(leagueId, '/keepers'),
  });
  const keepers = keepersQuery.data?.is_keeper_league ? keepersQuery.data : null;

  useScreenHeaderTitle(navigation, 'My Team', leagueName);
  const copy = useExperienceCopy();

  // Re-check on regaining focus; cached data stays on screen throughout.
  useFocusEffect(
    useCallback(() => {
      // Only what is older than its freshness window (or was invalidated by an edit): this tab stays mounted, so a plain
      // invalidate here would refetch both requests on every return to it.
      const now = Date.now();
      for (const queryKey of [queryKeys.myTeam(leagueId, lens), queryKeys.teamRankings(leagueId, lens)]) {
        if (shouldRefetchOnFocus(queryClient.getQueryState(queryKey), now, STALE_TIME_MS)) {
          void queryClient.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
        }
      }
    }, [queryClient, leagueId, lens]),
  );

  // Pull down re-reads the roster and the league ranking behind it.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const refreshTeam = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await Promise.allSettled([
        queryClient.refetchQueries({ queryKey: queryKeys.myTeam(leagueId, lens), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.teamRankings(leagueId, lens), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.myTeamNeeds(leagueId, lens), exact: true }),
      ]);
    } finally {
      setPullRefreshing(false);
    }
  }, [queryClient, leagueId, lens]);

  const myTeamData = myTeamQuery.data;
  // Retry for the quiet strip: re-reads only the reads that failed (needs and league rank).
  const refreshSupplements = useCallback(async () => {
    await Promise.allSettled([
      needsQuery.isError ? needsQuery.refetch() : undefined,
      teamRankingsQuery.isError ? teamRankingsQuery.refetch() : undefined,
    ]);
  }, [needsQuery, teamRankingsQuery]);
  // Best ball: Sleeper sets the lineup itself, so the suggested
  // starters/bench split is one roster list (suggested slot labels stripped).
  const bestBall = myTeamData?.best_ball === true;
  const rawStarters = useMemo<LineupPlayer[]>(() => myTeamData?.starters ?? [], [myTeamData]);
  const notShownLine = myTeamNotShownLine(myTeamData?.not_shown_count);
  const rawBench = useMemo<LineupPlayer[]>(() => myTeamData?.bench ?? [], [myTeamData]);
  // One roster basis for web and app (lib/rosterBasis.ts): position-ordered bench, and the best-ball single roster list.
  const basis = useMemo(() => buildRosterBasis(rawStarters, rawBench, bestBall), [rawStarters, rawBench, bestBall]);
  const starters: LineupPlayer[] = bestBall ? basis.activeBench : basis.starters;
  const activeBench: LineupPlayer[] = bestBall ? [] : basis.activeBench;
  const { irBench, taxiBench } = basis;
  const notice = myTeamData?.reason ? myTeamReasonMessage(myTeamData.reason, importedPlatformLabel(leagueId)) : null;
  const leagueSize = teamRankingsQuery.data?.teams.length ?? 0;
  const myTeam: TeamRanking | null = myTeamData?.roster_id
    ? teamRankingsQuery.data?.teams.find((team) => team.roster_id === myTeamData.roster_id) ?? null
    : null;

  const loading = isRestoring || myTeamQuery.isPending;
  // The page settles together: the supplements (rankings, needs, league settings, keepers) shape the roster block, so the screen waits for them
  // (or the short deadline) and shows once. A screen opened again from the cache has them already and shows at once (components/SettleGate.tsx).
  const settle = useSettleGate(!loading && !(teamRankingsQuery.isLoading || needsQuery.isLoading || guillotineQuery.isLoading || keepersQuery.isLoading));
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

  if (loading || !settle.settled) {
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView {...FOOTER_SCROLL}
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
        <ErrorState title="My Team didn't load" message={error} onRetry={() => void myTeamQuery.refetch()} />
      </View>
    );
  }

  if (notice) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <NotReadyState reason={myTeamData?.reason ?? ''} message={notice} onRetry={() => void myTeamQuery.refetch()} />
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

  const open = (key: InsightKey) => () => openInsight(navigation.navigate as never, key, leagueId, leagueName);
  const rank = (value: number | null | undefined, tied: boolean | undefined) => (value != null ? formatRank(value, Boolean(tied)) : '\u2014');
  const rankBars = [
    { key: 'power', label: TERMS.thisSeason, value: rank(myTeam?.power_rank, myTeam?.power_rank_tied), fill: rankFill(myTeam?.power_rank, leagueSize), onPress: open('power') },
    { key: 'starter', label: 'Starters', value: rank(myTeam?.starter_rank, myTeam?.starter_rank_tied), fill: rankFill(myTeam?.starter_rank, leagueSize), onPress: open('starter') },
    { key: 'bench', label: 'Bench', value: rank(myTeam?.bench_rank, myTeam?.bench_rank_tied), fill: rankFill(myTeam?.bench_rank, leagueSize), onPress: open('bench') },
  ];

  const needs = needsQuery.data?.ok ? needsQuery.data : null;
  const tiles = buildStrengthTiles(analysisRows, [...rawStarters, ...rawBench]);
  const bigNeed = needs?.biggest_need?.value ?? '';
  const needPosition = /^[A-Za-z]{1,3}$/.test(bigNeed) ? bigNeed.toUpperCase() : (needs?.weaknesses[0] ?? null);
  const hasNeed = Boolean(needs && needs.weaknesses.length > 0);
  // ONE hero button: with a named need it finds help on the waivers board, otherwise it opens trade ideas.
  // A look-ahead headline (rebuilding, few weeks left) is not a waiver patch: it opens trade ideas for that room.
  const lookAhead = isOffseasonNeed(needs?.biggest_need);
  // A page this league cannot open is never offered: an imported league has no Waivers or Trade Ideas, so its button is Grade a trade.
  const imported = isEspnLeagueId(leagueId);
  const heroStep = heroPrimaryAction({ lookAhead, needPosition, hasNeed, waiversOpen: !imported || espnRouteSupported('Waivers'), tradeIdeasOpen: !imported, gradeOpen: espnRouteSupported('Trades') });
  const heroPrimary = heroStep
    ? {
        label: heroStep.label,
        onPress: () =>
          heroStep.step === 'waivers'
            ? navigation.navigate('Waivers', { leagueId, leagueName })
            : navigation.navigate('Trades', heroStep.step === 'grade' ? { leagueId, leagueName, initialTab: 'make' } : { leagueId, leagueName }),
      }
    : null;
  const roomBars = buildRoomStrength({ roster: bestBall ? starters : [...starters, ...activeBench], starters: bestBall ? [] : starters, needs: needs?.needs_model ?? null });

  const flaggedStarters = bestBall ? 0 : starters.filter((p) => isActionableLineupIssue(p)).length;
  const openSlotsText = !bestBall ? openSlotsMessage(myTeamData?.open_slots) : null;
  const keeperIds = new Set(Object.entries(keepers?.players ?? {}).filter(([, info]) => info?.is_keeper).map(([id]) => id));
  const colorFor = (key: string) => (key === 'bench' ? withAlpha(colors.accent, 0.5) : key === 'ir' ? colors.warning : key === 'taxi' ? colors.textTertiary : colors.accent);
  const openRow = (p: { player_id: string }) => {
    const full = [...rawStarters, ...rawBench, ...idpRoster].find((x) => x.player_id === p.player_id);
    if (full) goToPlayer(full);
  };
  const lineupNotes = (
    <>
      {bestBall && myTeamData?.lineup_advice_message ? <AppText style={styles.bestBallNote}>{myTeamData.lineup_advice_message}</AppText> : null}
      {!bestBall && myTeamData?.lineup_basis_label && myTeamData.lineup_basis && myTeamData.lineup_basis !== 'season_value' ? (
        <AppText style={styles.disclaimer}>{myTeamData.lineup_basis_label}</AppText>
      ) : null}
      {openSlotsText ? <AppText style={[styles.disclaimer, { color: colors.warning, marginBottom: 0 }]}>{openSlotsText}</AppText> : null}
    </>
  );
  const lineupAction = flaggedStarters > 0 ? <Button label="Fix lineup" onPress={() => navigation.navigate('Matchup', { leagueId, leagueName })} /> : null;

  return (
    <SettleReveal animate={settle.animate} style={styles.root}>
      <GridBackground />
      <Animated.ScrollView onScroll={footerScroll} scrollEventThrottle={16} ref={scrollRef as any} refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshTeam()} />} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
        <PageFamilyTabs family="team" active="roster" leagueId={leagueId} leagueName={leagueName} padded={false} />
        {myTeamQuery.isRefetchError && myTeamData ? <RefreshFailedStrip onRetry={() => void refreshTeam()} /> : null}
        {myTeamData && (needsQuery.isError || teamRankingsQuery.isError) ? (
          <RefreshFailedStrip text="Your team's needs and league rank didn't load." onRetry={() => void refreshSupplements()} testID="myteam-supplements-failed" />
        ) : null}
        {myTeamData?.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={myTeamData.sleeper_data_as_of} /> : null}

        {/* ONE header row: the large title. Needs is a section under the roster, not a second tab row. */}
        <View style={styles.titleRow} testID="myteam-title-row">
          <View style={styles.titleWithInfo}>
            <LargeTitle>{MY_TEAM_COPY.title}</LargeTitle>
            <InfoMark label="My Team and value tiers" beginnerOnly lines={myTeamHelpLines(copy)} />
          </View>
        </View>

        <HeroEnter scope="my-team-hero">
          <TeamHero
            leagueId={leagueId}
            leagueName={leagueName}
            ranking={myTeam}
            leagueSize={leagueSize}
            roster={[...rawStarters, ...rawBench]}
            need={hasNeed ? needs?.biggest_need : null}
            needPosition={needPosition}
            primary={heroPrimary}
          />
        </HeroEnter>

        <>
            <View style={styles.roomsGap}>
              <HeroEnter scope="my-team-rooms">
                <RoomStrength bars={roomBars} />
              </HeroEnter>
            </View>
            {rosterTabs.map((t, i) => {
              const section = (
              <RosterSection
                key={t.key}
                testID={`roster-group-${t.key}`}
                title={t.key === 'starters' && !bestBall ? MY_TEAM_COPY.starters : t.label}
                players={t.players}
                collapsible={t.key === 'starters' ? !bestBall : t.key === 'bench'}
                shownCount={t.key === 'bench' ? BENCH_SHOWN : STARTERS_SHOWN}
                noun={t.key === 'bench' ? 'bench players' : 'starters'}
                showValue={t.key === 'idp'}
                keeperIds={keeperIds}
                onOpen={openRow}
                notes={t.key === 'starters' ? lineupNotes : undefined}
                after={t.key === 'starters' ? lineupAction : undefined}
              />
              );
              // The first group (starters) is what the page opens on; the rest mount right after it (components/AfterFirstPaint).
              return i === 0 ? section : <AfterFirstPaint key={t.key} stage={i} settleMs={40} minHeight={120}>{section}</AfterFirstPaint>;
            })}
            {notShownLine ? <AppText style={styles.notShownLine} testID="not-shown-line">{notShownLine}</AppText> : null}
            {keepers && (keepers.candidates ?? []).length > 0 ? (
              <ExpandRowGroup accent={colors.accent} testID="roster-groups">
                <KeeperCandidatesRow keepers={keepers} leagueId={leagueId} />
              </ExpandRowGroup>
            ) : null}
            {guillotineQuery.data?.ok && guillotineQuery.data.league_type_override !== undefined ? (
              <PressableScale style={styles.settingsRow} onPress={() => navigation.navigate('More', { leagueId, leagueName })} accessibilityRole="link" accessibilityLabel="League settings, open in Account" testID="league-settings">
                <AppText style={styles.linkRowText}>League settings</AppText>
                <AppText style={styles.linkRowText}>{'Account \u2192'}</AppText>
              </PressableScale>
            ) : null}
        </>

        <View onLayout={(e) => setNeedsY(e.nativeEvent.layout.y)} testID="needs-section" style={styles.needsSection}>
            <SectionHeading title={MY_TEAM_COPY.needs} topGap={spacing.lg} />
            {tiles.length > 0 ? (
              <PositionStrength
                tiles={tiles}
                need={null}
                primary={hasNeed && needPosition ? { label: imported ? 'Grade a trade' : tradeIdeasLabel(needPosition), onPress: () => navigation.navigate('Trades', imported ? { leagueId, leagueName, initialTab: 'make' } : { leagueId, leagueName }) } : null}
                needsModel={needs?.needs_model ?? null}
                onOpenPlayer={(p) => {
                  const full = [...rawStarters, ...rawBench].find((x) => x.player_id === p.player_id);
                  if (full) goToPlayer(full);
                }}
              />
            ) : null}
            <RankBarsModule bars={rankBars} footer={myTeam && hasArchetypeRead(myTeam) ? <TeamArchetypeRead team={myTeam} onOpenAge={open('age')} /> : undefined} />
            <AppText style={styles.teamValueLine} testID="team-value-line">
              {`Team value ${Math.round(teamValue).toLocaleString()}${!bestBall && starters.length > 0 ? ` \u00B7 Starters ${Math.round(startersValue).toLocaleString()}` : ''}`}
            </AppText>
            {composition.length > 1 ? <ValueSplit segments={composition} line={valueSplitLine(composition)} colorFor={colorFor} /> : null}
        </View>
        <ValuesCredit freshness={['values', 'injuries']} />
      </Animated.ScrollView>
    </SettleReveal>
  );
}

const KEEPER_PENALTY_SAVE_FAILED = "Couldn't save the round penalty. It's back to what it was.";

const KEEPER_BASIS_LABEL: Record<string, string> = {
  league_setting: 'from the league setting',
  previous_draft: "from last year's draft keepers",
  declared_keepers: 'from your declared keepers',
};

/** Keep-or-cut candidates ranked by estimated surplus (keeper leagues only), as a row of the grouped list. */
function KeeperCandidatesRow({ keepers, leagueId }: { keepers: KeepersResponse; leagueId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const queryClient = useQueryClient();
  const { lens } = useValuationLens(leagueId);
  const [penaltyError, setPenaltyError] = useState<string | null>(null);
  const onPenalty = useCallback(
    (key: string) => {
      const penalty = Number(key);
      setPenaltyError(null);
      queryClient.setQueryData<KeepersResponse>(queryKeys.keepers(leagueId, lens), (prev) =>
        prev ? { ...prev, round_penalty: penalty } : prev,
      );
      const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.keepers(leagueId, lens) });
      // Only a failed SAVE is reported; the refetch puts the server's value back either way.
      api.setKeeperRoundPenalty(leagueId, penalty).then(refresh, () => {
        setPenaltyError(KEEPER_PENALTY_SAVE_FAILED);
        void refresh();
      });
    },
    [leagueId, lens, queryClient],
  );
  const candidates = keepers.candidates ?? [];
  return (
    <ExpandRow testID="roster-group-keepers" label={`Keepers, ${candidates.length} candidates`} icon="awards" tone="success" title={`Keepers \u00b7 ${candidates.length}`} value={keepers.keep_count != null ? `Keep ${keepers.keep_count}` : undefined}>
      <AppText style={styles.disclaimer}>
        {`Keep up to ${keepers.keep_count} ${KEEPER_BASIS_LABEL[keepers.keep_count_basis ?? ''] ?? ''}. Rounds and surplus are estimates.`}
      </AppText>
      <AppText style={styles.disclaimer}>Round penalty</AppText>
      <SegmentedTabBar
        options={['0', '1', '2', '3'].map((n) => ({ key: n, label: n }))}
        active={String(keepers.round_penalty ?? 0)}
        onChange={onPenalty}
      />
      {penaltyError ? (
        <AppText style={styles.disclaimer} accessibilityLiveRegion="polite" testID="keeper-penalty-save-failed">
          {penaltyError}
        </AppText>
      ) : null}
      <View>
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
      </View>
    </ExpandRow>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
  roomsGap: { marginVertical: spacing.md },
  tabBar: { marginBottom: spacing.md },
  titleWithInfo: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.sm, marginBottom: TITLE_BLOCK_GAP },
  needsSection: { gap: spacing.sm },
  teamValueLine: { fontSize: FS.bodySm, color: colors.textSecondary, paddingHorizontal: spacing.xs },
  notShownLine: { fontSize: FS.caption, color: colors.textTertiary, paddingHorizontal: spacing.xs },
  skeletonList: { padding: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm },
  analysisRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  analysisStatus: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 6 },
  roomMeter: { flexDirection: 'row', gap: 4, width: '100%', maxWidth: 144 },
  roomMeterSegment: { flex: 1, height: 6, borderRadius: 3 },
  analysisBody: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20, paddingBottom: spacing.sm },
  analysisNotes: { marginTop: spacing.sm },
  compBar: { flexDirection: 'row', height: 12, borderRadius: radii.pill, overflow: 'hidden', marginBottom: spacing.md },
  compLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  compLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compDot: { width: 8, height: 8, borderRadius: radii.pill },
  compLegendText: { fontSize: FS.label, color: colors.textSecondary },
  compLegendPct: { fontSize: FS.label, fontWeight: '800', color: colors.textPrimary },
  rosterEmpty: { fontSize: FS.bodySm, color: colors.textTertiary, paddingVertical: spacing.md },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  disclaimer: { fontSize: FS.label, color: colors.textTertiary, lineHeight: 19, marginBottom: spacing.md },
  analyticsHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  analyticsRingWrap: { alignItems: 'center' },
  analyticsRingCaption: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.1,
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
  analyticsRankLine: { fontSize: FS.bodySm, color: colors.textSecondary },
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
  sectionTotal: { fontSize: FS.caption, fontWeight: '700', color: colors.accent, letterSpacing: 0.1 },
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
  valueLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.1 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  linkRowText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  notice: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  bestBallNote: { color: colors.textSecondary, lineHeight: 20, marginBottom: spacing.md },
  error: { color: colors.danger, textAlign: 'center' },
  });
}
