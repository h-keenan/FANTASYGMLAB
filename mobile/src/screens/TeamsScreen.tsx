import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useValuationLens } from '../context/ValuationLensContext';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import NotReadyState from '../components/NotReadyState';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import PlayoffOddsSection from '../components/PlayoffOddsSection';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import { SkeletonPage } from '../components/Skeleton';
import { useSettleGate } from '../lib/useSettle';
import { SettleReveal } from '../components/SettleGate';
import GridBackground from '../components/GridBackground';
import ManagerProfileModal from '../components/ManagerProfileModal';
import HoldWhileClosing from '../components/HoldWhileClosing';
import InfoMark from '../components/InfoMark';
import PageFamilyTabs from '../components/PageFamilyTabs';
import { RankBoardList } from '../components/RankBoards';
import { RANK_BOARD_ORDER, type RankBoardKey } from '../lib/rankBoards';
import { RankingsHero, TopAndYouList } from '../components/RankingsGlass';
import SegmentedControl from '../components/SegmentedControl';
import EmptyState from '../components/EmptyState';
import { LargeTitle } from '../components/TitleKit';
import { RANKINGS_COPY, type RankingsView } from '../lib/leagueRankingsView';
import { STANDINGS_EMPTY } from '../lib/leagueStandings';
import { ReSettle } from '../components/Motion';
import NextSteps from '../components/NextSteps';
import LeagueMore from '../components/LeagueMore';
import ValuesCredit from '../components/ValuesCredit';
import { api, type TeamRanking } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { isEspnLeagueId, leagueServes } from '../lib/leaguePlatform';
import { useOrbClearance } from '../lib/orbLayout';
import { rankingsReasonMessage } from '../lib/notReadyPages';
import { queryKeys } from '../lib/queryKeys';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { leagueRecapAvailable } from '../lib/leaguePlatform';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import ErrorState from '../components/ErrorState';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'Teams'>;
type TeamsNavigation = NativeStackNavigationProp<RootStackParamList>;

type RankingMetric = NonNullable<Props['route']['params']['metric']>;

/**
 * The League Rankings page, same organization as the website's LeagueRankingsContent: ONE list under the hero that the
 * Standings / This season switch controls ("Top 3 and you", every team behind "See all"), then Playoff Odds and the five
 * rank boards. A row opens the team sheet (record, power rank, strengths, injuries, the full roster tab, manager tendencies).
 */
const RANKINGS_INFO = {
  label: 'How the rankings work',
  lines: [
    'Standings orders teams by record. This season orders them by Roster Power: roster strength (starters plus bench), not record, so you can see exactly where every team in the league stacks up.',
    'Your team is marked You and highlighted.',
  ],
};

/**
 * League Rankings: the Roster Power list, then Playoff Odds as a section and the five rank boards (Franchise Value, Draft
 * Capital, Starter Quality, Bench Depth, Roster Age) as collapsed modules, in the website's order. Playoff Odds stays
 * Pro-gated: the section locks when the plan is Free and renders the same PremiumLock when the backend withholds it. The
 * retired 'PlayoffOdds' route and the GM orb's "Playoff Odds" entry arrive with `initialTab: 'playoff'`, and an insight
 * link (My Team's Age tile) arrives with `metric`: the screen scrolls to that section and opens the board.
 */
export default function TeamsScreen({ route, navigation }: Props) {
  const { leagueId, leagueName, metric, initialTab } = route.params;
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Playoff Odds was never available for ESPN leagues (the old route sat behind the ESPN gate), so ESPN has no such section.
  const espn = isEspnLeagueId(leagueId);
  const target = useMemo(() => sectionTarget(initialTab, metric, espn), [initialTab, metric, espn]);

  return (
    <View style={styles.root}>
      <GridBackground />
      <View style={[styles.topSection, { paddingTop: headerHeight }]}>
        <PageFamilyTabs family="league" active="rankings" leagueId={leagueId} leagueName={leagueName} />
      </View>
      <View style={styles.contentArea}>
        <RankingsPanel leagueId={leagueId} leagueName={leagueName} target={target} showPlayoffOdds={leagueServes(leagueId, '/playoff-odds')} navigation={navigation} />
      </View>
    </View>
  );
}

type SectionTarget = 'playoff' | RankBoardKey | null;

/** Which section a deep link asks for: Playoff Odds, or one of the five boards by its metric name. */
function sectionTarget(initialTab: 'rankings' | 'playoff' | undefined, metric: RankingMetric | undefined, espn: boolean): SectionTarget {
  if (initialTab === 'playoff' && !espn) return 'playoff';
  if (metric && (RANK_BOARD_ORDER as readonly string[]).includes(metric)) return metric as RankBoardKey;
  return null;
}

function RankingsPanel({
  leagueId,
  leagueName,
  target,
  showPlayoffOdds,
  navigation,
}: {
  leagueId: string;
  leagueName: string;
  target: SectionTarget;
  showPlayoffOdds: boolean;
  navigation: TeamsNavigation;
}) {
  const orbClearance = useOrbClearance();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [rankingsView, setRankingsView] = useState<RankingsView>('power');
  const queryClient = useQueryClient();
  const [profileTeam, setProfileTeam] = useState<{ rosterId: number | string; teamName: string; ownerName: string; avatarId: string } | null>(null);
  // Gates every query below until the persisted AsyncStorage cache has
  // finished hydrating back into the in-memory QueryClient — same guard
  // Dashboard/Matchup use, so a query here never fires before last session's
  // cached response is restored.
  const isRestoringCache = useIsRestoring();
  // The league's valuation lens: every read here sends it and carries it in its cache key, and none starts until it is known (no Dynasty flash in a redraft league).
  const { lens, lensReady } = useValuationLens(leagueId);
  const isRestoring = isRestoringCache || !lensReady;

  // Team avatars (best effort: a row without one shows the initials).
  const teamProfilesQuery = useQuery({
    queryKey: queryKeys.teamProfiles(leagueId),
    queryFn: () => api.getLeagueTeamProfiles(leagueId),
    enabled: !isRestoring,
  });
  // Which team is yours (the "You" row and the hero); best effort too.
  const myRosterQuery = useQuery({
    queryKey: queryKeys.myRoster(leagueId),
    queryFn: () => api.getMyRoster(leagueId),
    enabled: !isRestoring,
  });
  // Same endpoint Dashboard's League Pulse section and MyTeamScreen's Team
  // Snapshot both fetch — shares one cache entry under
  // queryKeys.teamRankings(leagueId, lens) instead of each screen hitting it
  // independently. The whole page is built from it.
  const teamRankingsQuery = useQuery({
    queryKey: queryKeys.teamRankings(leagueId, lens),
    queryFn: () => api.getLeagueTeamRankings(leagueId, { lens }),
    enabled: !isRestoring,
  });

  useScreenHeaderTitle(navigation, 'League Rankings', leagueName);

  // League is a tab root: tapping its bar item again scrolls this page to the top (the tab stack pops to this root first).
  const listRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  useScrollToTop(listRef);
  // A deep link (Playoff Odds, or a board by its metric) scrolls to that section once it has been laid out, once per request.
  const footerY = useRef<number | null>(null);
  const sectionY = useRef<Record<string, number>>({});
  const scrolledFor = useRef<SectionTarget>(null);
  const scrollToTarget = useCallback(() => {
    if (!target || scrolledFor.current === target) return;
    const inFooter = sectionY.current[target];
    if (footerY.current == null || inFooter == null) return;
    scrolledFor.current = target;
    listRef.current?.scrollTo({ y: Math.max(0, footerY.current + inFooter - spacing.sm), animated: true });
  }, [target]);
  useEffect(() => {
    scrolledFor.current = null;
    scrollToTarget();
  }, [target, scrollToTarget]);
  // Always re-check on regaining focus, through React Query: invalidating marks each query stale and triggers its
  // background refetch if it's currently mounted — cached data stays on screen throughout, never cleared first.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.teamProfiles(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myRoster(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teamRankings(leagueId, lens) });
    }, [queryClient, leagueId, lens]),
  );

  const rankings = teamRankingsQuery.data;
  const myRosterId = myRosterQuery.data?.roster ? String(myRosterQuery.data.roster.roster_id ?? '') : '';
  const avatarIdByRoster = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [rosterId, profile] of Object.entries(teamProfilesQuery.data?.profiles ?? {})) map[rosterId] = profile?.avatar_id || '';
    return map;
  }, [teamProfilesQuery.data]);
  // An imported league has no team sheet or manager tendencies (its platform answers neither): its rows are not tappable.
  const canOpenTeam = leagueServes(leagueId, '/teams/0/sheet');
  const openTeam = useCallback(
    (team: TeamRanking) => {
      setProfileTeam({
        rosterId: team.roster_id,
        teamName: team.team_name || 'Team',
        ownerName: team.owner_name || '',
        avatarId: avatarIdByRoster[team.roster_id] ?? '',
      });
    },
    [avatarIdByRoster],
  );

  // The page is built from the rankings read alone: loading until it answers, an error only when it has nothing to show.
  const loading = isRestoring || teamRankingsQuery.isPending;
  const error = teamRankingsQuery.isError && !rankings ? toUserErrorMessage(teamRankingsQuery.error, 'Failed to load teams.') : null;
  // Same "not ready" state as the website (no teams yet, or the engine says why), with the page's own sentence and a Check again button.
  const notReady = rankings != null && rankings.teams.length === 0;
  const settle = useSettleGate(!loading && !myRosterQuery.isLoading);

  // Pull down re-reads the league's teams and standings.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const refreshTeams = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await Promise.allSettled([teamProfilesQuery.refetch(), myRosterQuery.refetch(), teamRankingsQuery.refetch()]);
    } finally {
      setPullRefreshing(false);
    }
  }, [teamProfilesQuery, myRosterQuery, teamRankingsQuery]);

  // The page settles together: your own roster decides whether "Your standing" sits above Top 3, so the screen waits for it (or the short deadline) and shows once.
  if (loading || !settle.settled) {
    return <SkeletonPage label="your team" layout="list" family="team" />;
  }

  if (error) {
    return (
      <View style={styles.center}>
        <ErrorState title="Couldn't load teams" message={error} onRetry={() => void teamRankingsQuery.refetch()} />
      </View>
    );
  }

  return (
    <SettleReveal animate={settle.animate} style={styles.root}>
      <GridBackground />
      <ReSettle changeKey={`${rankingsView}:${(rankings?.teams ?? []).slice(0, 24).map((t) => t.roster_id).join(',')}`}>
      <ScrollView {...FOOTER_SCROLL}
        ref={listRef}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshTeams()} />}
        style={styles.list}
        contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
      >
        <View style={styles.infoNoteWrap}>
          <View style={styles.titleRow} testID="rankings-title-row">
            <View style={styles.titleLeft}>
              <LargeTitle>{RANKINGS_COPY.title}</LargeTitle>
              <InfoMark label={RANKINGS_INFO.label} lines={RANKINGS_INFO.lines} />
            </View>
            {notReady ? null : (
              <View style={styles.titleSwitch}>
                <SegmentedControl<RankingsView>
                  testID="rankings-view-select"
                  options={[
                    { key: 'standings', label: RANKINGS_COPY.standings },
                    { key: 'power', label: RANKINGS_COPY.power },
                  ]}
                  active={rankingsView}
                  onChange={setRankingsView}
                />
              </View>
            )}
          </View>
          {notReady || !rankings ? null : (
            <>
              {myRosterQuery.isError ? <RefreshFailedStrip text="Couldn't find your team, so your row and summary are hidden." onRetry={() => void myRosterQuery.refetch()} testID="teams-roster-failed" /> : null}
              <RankingsHero
                teams={rankings.teams}
                myRosterId={myRosterId}
                playoffTeams={rankings.playoff_teams}
                weekLabel={rankings.week_label}
                standingsAvailable={rankings.standings_available !== false}
              />
              {rankingsView === 'standings' && !rankings.standings_available ? (
                <EmptyState icon="information-circle-outline" title={rankings.standings_message || STANDINGS_EMPTY} />
              ) : (
                <TopAndYouList key={rankingsView} teams={rankings.teams} view={rankingsView} myRosterId={myRosterId} avatarIdByRoster={avatarIdByRoster} onOpenTeam={canOpenTeam ? openTeam : undefined} />
              )}
            </>
          )}
        </View>
        {notReady ? (
          <NotReadyState reason={rankings?.reason ?? ''} message={rankingsReasonMessage(rankings?.reason ?? '')} onRetry={() => void teamRankingsQuery.refetch()} />
        ) : (
          <View onLayout={(e) => { footerY.current = e.nativeEvent.layout.y; scrollToTarget(); }}>
            {showPlayoffOdds ? (
              <View onLayout={(e) => { sectionY.current.playoff = e.nativeEvent.layout.y; scrollToTarget(); }}>
                <PlayoffOddsSection leagueId={leagueId} leagueName={leagueName} myRosterId={myRosterId} />
              </View>
            ) : null}
            {rankings ? (
              <RankBoardList
                teams={rankings.teams}
                myRosterId={myRosterId}
                avatarIdByRoster={avatarIdByRoster}
                onOpenTeam={canOpenTeam ? openTeam : undefined}
                target={target}
                onSectionLayout={(board, y) => { sectionY.current[board] = y; scrollToTarget(); }}
              />
            ) : null}
            <LeagueMore teams={rankings?.teams} leagueId={leagueId} leagueName={leagueName} onOpenRecap={leagueRecapAvailable(leagueId) ? () => navigation.navigate('News', { leagueId, leagueName, initialTab: 'league' }) : undefined} />
            <NextSteps title="Make a move" steps={['trade-hub', 'matchup']} leagueId={leagueId} leagueName={leagueName} />
          </View>
        )}
        <ValuesCredit />
      </ScrollView>
      </ReSettle>
      <HoldWhileClosing>
        {profileTeam ? (
          <ManagerProfileModal
            visible
            onClose={() => setProfileTeam(null)}
            leagueId={leagueId}
            leagueName={leagueName}
            rosterId={profileTeam.rosterId}
            teamName={profileTeam.teamName}
            ownerName={profileTeam.ownerName}
            avatarId={profileTeam.avatarId}
          />
        ) : null}
      </HoldWhileClosing>
    </SettleReveal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    topSection: { backgroundColor: 'transparent' },
    contentArea: { flex: 1 },
    list: { backgroundColor: 'transparent' },
    listContent: { padding: spacing.lg },
    infoNoteWrap: { marginBottom: spacing.md, gap: spacing.md },
    titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    titleLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1 },
    titleSwitch: { flexBasis: 212, flexShrink: 1, minWidth: 150 },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      backgroundColor: colors.background,
    },
  });
}
