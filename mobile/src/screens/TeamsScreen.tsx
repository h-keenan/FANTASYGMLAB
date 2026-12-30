import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useValuationLens } from '../context/ValuationLensContext';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import ToneBadge from '../components/ToneBadge';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import Icon from '../components/Icon';
import PlayoffOddsSection from '../components/PlayoffOddsSection';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import { SkeletonPage } from '../components/Skeleton';
import LeagueHeaderMenu from '../components/LeagueHeaderMenu';
import GridBackground from '../components/GridBackground';
import ManagerProfileModal from '../components/ManagerProfileModal';
import HoldWhileClosing from '../components/HoldWhileClosing';
import InfoMark from '../components/InfoMark';
import SectionHeading from '../components/SectionHeading';
import PageFamilyTabs from '../components/PageFamilyTabs';
import RankBoardSection from '../components/RankBoards';
import { RANK_BOARD_ORDER, type RankBoardKey } from '../lib/rankBoards';
import TeamAvatar from '../components/TeamAvatar';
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
import { isEspnLeagueId } from '../lib/leaguePlatform';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, percentileColor, percentileFromRank } from '../lib/percentile';
import { queryKeys } from '../lib/queryKeys';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { toneColor as sharedToneColor } from '../lib/verdictToneTheme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import ErrorState from '../components/ErrorState';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'Teams'>;
type TeamsNavigation = NativeStackNavigationProp<RootStackParamList>;

type RankingMetric = NonNullable<Props['route']['params']['metric']>;

/**
 * The league list's config: Roster Power, the long-standing default. The other five rankings (Franchise Value, Draft
 * Capital, Starter Quality, Bench Depth, Roster Age) are the collapsed rank boards under the list (components/RankBoards.tsx),
 * the same order as the website. Every rank here already exists on `TeamRanking` for every team in the league
 * (modules/team_eval.py + modules/league_rankings.py via getLeagueTeamRankings), nothing is computed client-side.
 */
const POWER_CONFIG = {
  title: 'League Rankings',
  pillLabel: 'ROSTER POWER',
  infoLabel: 'How Roster Power works',
  infoText:
    'Teams are ordered by Roster Power: roster strength (starters + bench), not record, so you can see exactly where every team in the league stacks up. Your team is marked You and highlighted below.',
  rank: (team: TeamRanking) => team.power_rank,
  tied: (team: TeamRanking) => team.power_rank_tied,
  detail: undefined as ((team: TeamRanking) => string | null) | undefined,
};

interface TeamRow {
  rosterId: number | string;
  teamName: string;
  ownerName: string;
  avatarId: string;
  playerIds: string[];
  isMine: boolean;
  metricRank: number | null;
  metricRankTied: boolean;
  metricDetail: string | null;
  recordLabel: string | null;
  archetypeLabel: string | null;
  tradeTendency: string | null;
  /** Zero, one, or several real, data-backed team signals (see
   * TEAM_BADGE_VISUALS) — a team can plausibly earn more than one at once
   * (e.g. both "Highly Active" and "Pick Hoarder"), so this always renders
   * as a wrapping row rather than a single slot. */
  signalBadges: string[];
}

/** Visual treatment for every real, data-backed team signal shown on a
 * Teams row — same icon-plus-colored-text pattern the "Real history of
 * buying/selling" trade-tendency badge already uses (TeamRowCard below),
 * reused rather than inventing a new chip/box treatment. Tone picks the
 * semantic color token that actually matches each signal's meaning
 * (mobile/UI_COLOR_SYSTEM_AUDIT.md: one consistent meaning per color
 * family) — most of these are neutral play-style descriptors (textSecondary),
 * while the two with a real positive/negative read (an active streak, a
 * roster-concentration risk) get success/danger. */
const TEAM_BADGE_VISUALS: Record<string, { icon: keyof typeof Ionicons.glyphMap; tone: 'neutral' | 'positive' | 'negative' }> = {
  'Highly Active': { icon: 'flash', tone: 'neutral' },
  'Quiet Manager': { icon: 'pause', tone: 'neutral' },
  'Pick Hoarder': { icon: 'layers', tone: 'neutral' },
  'Pick Seller': { icon: 'swap-horizontal', tone: 'neutral' },
  'Veteran Collector': { icon: 'time', tone: 'neutral' },
  'Youth Builder': { icon: 'leaf', tone: 'neutral' },
  'Hot Streak': { icon: 'flame', tone: 'positive' },
  'Cold Streak': { icon: 'snow', tone: 'negative' },
  'Top-Heavy Roster': { icon: 'alert-circle', tone: 'negative' },
};

function toneColor(tone: 'neutral' | 'positive' | 'negative', colors: ThemeColors): string {
  if (tone === 'positive') return colors.success;
  if (tone === 'negative') return sharedToneColor(colors, 'negative');
  return colors.textSecondary;
}

/** Metric-independent roster data — fetched once per league focus, not
 * refetched on every in-screen metric switch. The in-screen switcher below
 * only needs to re-derive rank/detail/sort per `TeamRanking` already held
 * here (see the `teams` memo), not re-hit the network. */
interface BaseTeamRow {
  rosterId: number | string;
  teamName: string;
  ownerName: string;
  avatarId: string;
  playerIds: string[];
  isMine: boolean;
  ranking: TeamRanking | undefined;
}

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
        <RankingsPanel leagueId={leagueId} leagueName={leagueName} target={target} showPlayoffOdds={!espn} navigation={navigation} />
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
  const config = POWER_CONFIG;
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

  const teamProfilesQuery = useQuery({
    queryKey: queryKeys.teamProfiles(leagueId),
    queryFn: () => api.getLeagueTeamProfiles(leagueId),
    enabled: !isRestoring,
  });
  const rostersQuery = useQuery({
    queryKey: queryKeys.leagueRosters(leagueId),
    queryFn: () => api.getLeagueRosters(leagueId),
    enabled: !isRestoring,
  });
  const myRosterQuery = useQuery({
    queryKey: queryKeys.myRoster(leagueId),
    queryFn: () => api.getMyRoster(leagueId),
    enabled: !isRestoring,
  });
  // Same endpoint Dashboard's League Pulse section and MyTeamScreen's Team
  // Snapshot both fetch — shares one cache entry under
  // queryKeys.teamRankings(leagueId, lens) instead of each screen hitting it
  // independently.
  const teamRankingsQuery = useQuery({
    queryKey: queryKeys.teamRankings(leagueId, lens),
    queryFn: () => api.getLeagueTeamRankings(leagueId, { lens }),
    enabled: !isRestoring,
  });

  useScreenHeaderTitle(navigation, config.title, leagueName);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <LeagueHeaderMenu leagueId={leagueId} leagueName={leagueName} />
      ),
    });
  }, [navigation, leagueId, styles]);

  // Matches the previous useFocusEffect's cadence (always re-check on
  // regaining focus) but through React Query: invalidating marks each query
  // stale and triggers its background refetch if it's currently mounted —
  // cached data stays on screen throughout, never cleared first.
  // League is a tab root: tapping its bar item again scrolls this list to the top (the tab stack pops to this root first).
  const listRef = useRef<FlatList>(null);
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
    listRef.current?.scrollToOffset({ offset: Math.max(0, footerY.current + inFooter - spacing.sm), animated: true });
  }, [target]);
  useEffect(() => {
    scrolledFor.current = null;
    scrollToTarget();
  }, [target, scrollToTarget]);
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.teamProfiles(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.leagueRosters(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myRoster(leagueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teamRankings(leagueId, lens) });
    }, [queryClient, leagueId, lens]),
  );

  // Metric-independent roster data, derived from the four queries above —
  // the in-screen metric switcher re-derives per-metric rank/sort from this
  // below instead of refetching, so switching metrics stays instant/in-place.
  // `myRosterQuery`/`teamRankingsQuery` are best-effort enrichment (the "You"
  // badge and rank pills, not core to rendering a row at all), so a failure
  // on either just falls back to an empty/undefined read here rather than
  // blocking the whole screen — same soft-fail the old Promise.all
  // `.catch()` fallbacks gave them.
  const baseRows: BaseTeamRow[] = useMemo(() => {
    const profiles = teamProfilesQuery.data?.profiles;
    const rosters = rostersQuery.data?.rosters;
    if (!profiles || !rosters) return [];
    const myRosterId = myRosterQuery.data?.roster
      ? String(myRosterQuery.data.roster.roster_id ?? '')
      : '';
    const rankingsByRoster = new Map(
      (teamRankingsQuery.data?.teams ?? []).map((team) => [team.roster_id, team]),
    );
    return rosters.map((roster) => {
      const rosterId = String(roster.roster_id ?? '');
      const players = Array.isArray(roster.players) ? roster.players : [];
      const profile = profiles[rosterId];
      return {
        rosterId,
        teamName: profile?.team_name || 'Unclaimed team',
        ownerName: profile?.owner_name || '',
        avatarId: profile?.avatar_id || '',
        playerIds: players.map(String),
        isMine: Boolean(myRosterId) && rosterId === myRosterId,
        ranking: rankingsByRoster.get(rosterId),
      };
    });
  }, [teamProfilesQuery.data, rostersQuery.data, myRosterQuery.data, teamRankingsQuery.data]);

  // Only teamProfiles/rosters are core to rendering any row at all — myRoster
  // ("You" badge) and teamRankings (rank pills) are best-effort enrichment
  // that can paint in slightly afterward without blocking the initial list.
  const loading = isRestoring || teamProfilesQuery.isPending || rostersQuery.isPending;
  const error =
    (teamProfilesQuery.isError && !teamProfilesQuery.data) || (rostersQuery.isError && !rostersQuery.data)
      ? toUserErrorMessage(teamProfilesQuery.error ?? rostersQuery.error, 'Failed to load teams.')
      : null;

  // Per-metric rank/detail + sort, derived from the metric-independent fetch
  // above — switching `metric` here never re-hits the network.
  const teams: TeamRow[] = useMemo(() => {
    const rows = baseRows.map((row) => {
      const { ranking } = row;
      return {
        rosterId: row.rosterId,
        teamName: row.teamName,
        ownerName: row.ownerName,
        avatarId: row.avatarId,
        playerIds: row.playerIds,
        isMine: row.isMine,
        metricRank: ranking ? config.rank(ranking) : null,
        metricRankTied: ranking ? config.tied(ranking) : false,
        metricDetail: ranking && config.detail ? config.detail(ranking) : null,
        recordLabel: ranking?.record_label ?? null,
        archetypeLabel: ranking?.archetype_label ?? null,
        tradeTendency: ranking?.trade_tendency && ranking.trade_tendency !== 'Neutral' ? ranking.trade_tendency : null,
        signalBadges: ranking?.team_badges ?? [],
      };
    });
    // Pure metric-rank order — no longer pins the caller's own team first,
    // since that made a rank-4 team appear above rank-1 with no explanation.
    // The "You" badge + left-accent row below is how a user finds their own
    // row now instead of it always being #1 in the list regardless of rank.
    rows.sort((a, b) => {
      if (a.metricRank == null && b.metricRank == null) return 0;
      if (a.metricRank == null) return 1;
      if (b.metricRank == null) return -1;
      return a.metricRank - b.metricRank;
    });
    return rows;
  }, [baseRows, config]);

  // Percentile denominator is the count of teams the backend actually ranked
  // for this metric (not every roster — an unclaimed team has no rank and
  // shouldn't shrink the league size other teams are compared against).
  const myRanking = useMemo(() => baseRows.find((row) => row.isMine)?.ranking, [baseRows]);
  const myRosterId = String(baseRows.find((row) => row.isMine)?.rosterId ?? '');
  const rankedTeamCount = useMemo(() => teams.filter((team) => team.metricRank != null).length, [teams]);
  const openTeamProfile = useCallback(
    (item: TeamRow) => setProfileTeam({ rosterId: item.rosterId, teamName: item.teamName, ownerName: item.ownerName, avatarId: item.avatarId }),
    [],
  );
  const openTeamRoster = useCallback(
    (item: TeamRow) =>
      navigation.navigate('TeamRoster', {
        ownerName: item.teamName,
        playerIds: item.playerIds,
        leagueId,
        leagueName,
        rosterId: String(item.rosterId),
      }),
    [navigation, leagueId, leagueName],
  );
  const avatarIdByRoster = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of baseRows) map[String(row.rosterId)] = row.avatarId;
    return map;
  }, [baseRows]);
  const openStandingsTeam = useCallback(
    (team: TeamRanking) => {
      const base = baseRows.find((row) => String(row.rosterId) === team.roster_id);
      setProfileTeam({
        rosterId: team.roster_id,
        teamName: team.team_name || base?.teamName || 'Team',
        ownerName: team.owner_name || base?.ownerName || '',
        avatarId: base?.avatarId ?? '',
      });
    },
    [baseRows],
  );
  const lastTeamIndex = teams.length - 1;
  const renderTeamItem = useCallback(
    ({ item, index }: { item: TeamRow; index: number }) => (
      <TeamRowCard
        item={item}
        isFirst={index === 0}
        isLast={index === lastTeamIndex}
        rankedTeamCount={rankedTeamCount}
        pillLabel={config.pillLabel}
        showTrophy
        colors={colors}
        styles={styles}
        onOpenProfile={openTeamProfile}
        onPress={openTeamRoster}
      />
    ),
    [lastTeamIndex, rankedTeamCount, config.pillLabel, colors, styles, openTeamProfile, openTeamRoster],
  );

  // Pull down re-reads the league's teams, rosters and standings.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const refreshTeams = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await Promise.allSettled([teamProfilesQuery.refetch(), rostersQuery.refetch(), myRosterQuery.refetch(), teamRankingsQuery.refetch()]);
    } finally {
      setPullRefreshing(false);
    }
  }, [teamProfilesQuery, rostersQuery, myRosterQuery, teamRankingsQuery]);

  if (loading) {
    return <SkeletonPage label="your team" layout="list" family="team" />;
  }

  if (error) {
    return (
      <View style={styles.center}>
        <ErrorState
          title="Couldn't load teams"
          message={error}
          onRetry={() => {
            void teamProfilesQuery.refetch();
            void rostersQuery.refetch();
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <ReSettle changeKey={`${rankingsView}:${teams.slice(0, 24).map((t) => t.rosterId).join(',')}`}>
      <FlatList {...FOOTER_SCROLL}
        ref={listRef}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshTeams()} />}
        ListFooterComponent={
          <View onLayout={(e) => { footerY.current = e.nativeEvent.layout.y; scrollToTarget(); }}>
            {showPlayoffOdds ? (
              <View onLayout={(e) => { sectionY.current.playoff = e.nativeEvent.layout.y; scrollToTarget(); }}>
                <PlayoffOddsSection leagueId={leagueId} leagueName={leagueName} myRosterId={myRosterId} />
              </View>
            ) : null}
            {teamRankingsQuery.data && teamRankingsQuery.data.teams.length > 0
              ? RANK_BOARD_ORDER.map((board) => (
                  <View key={board} onLayout={(e) => { sectionY.current[board] = e.nativeEvent.layout.y; scrollToTarget(); }}>
                    <RankBoardSection board={board} teams={teamRankingsQuery.data!.teams} myRosterId={myRosterId} avatarIdByRoster={avatarIdByRoster} onOpenTeam={openStandingsTeam} forceOpen={target === board} />
                  </View>
                ))
              : null}
            <LeagueMore teams={teamRankingsQuery.data?.teams} leagueId={leagueId} leagueName={leagueName} onOpenRecap={() => navigation.navigate('News', { leagueId, leagueName, initialTab: 'league' })} />
            <NextSteps title="Make a move" steps={['trade-hub', 'matchup']} leagueId={leagueId} leagueName={leagueName} />
            <ValuesCredit />
          </View>
        }
        style={styles.list}
        contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
        data={teams}
        keyExtractor={(item) => String(item.rosterId)}
        ListHeaderComponent={
          <View style={styles.infoNoteWrap}>
            <View style={styles.titleRow} testID="rankings-title-row">
              <LargeTitle>{RANKINGS_COPY.title}</LargeTitle>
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
            </View>
            {myRanking && teamRankingsQuery.data ? (
              <RankingsHero
                teams={teamRankingsQuery.data.teams}
                myRosterId={myRosterId}
                playoffTeams={teamRankingsQuery.data.playoff_teams}
                weekLabel={teamRankingsQuery.data.week_label}
                standingsAvailable={teamRankingsQuery.data.standings_available !== false}
              />
            ) : null}
            {teamRankingsQuery.data ? (
              rankingsView === 'standings' && !teamRankingsQuery.data.standings_available ? (
                <EmptyState icon="information-circle-outline" title={teamRankingsQuery.data.standings_message || STANDINGS_EMPTY} />
              ) : (
                <TopAndYouList
                  key={rankingsView}
                  teams={teamRankingsQuery.data.teams}
                  view={rankingsView}
                  myRosterId={myRosterId}
                  avatarIdByRoster={avatarIdByRoster}
                  onOpenTeam={openStandingsTeam}
                />
              )
            ) : null}
            <SectionHeading title={config.title} info={<InfoMark label={config.infoLabel} lines={[config.infoText]} />} />
          </View>
        }
        renderItem={renderTeamItem}
      />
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
    </View>
  );
}

const TeamRowCard = React.memo(function TeamRowCard({
  item,
  isFirst,
  isLast,
  rankedTeamCount,
  pillLabel,
  showTrophy,
  colors,
  styles,
  onPress,
  onOpenProfile,
}: {
  item: TeamRow;
  isFirst: boolean;
  isLast: boolean;
  rankedTeamCount: number;
  pillLabel: string;
  /** Trophy-for-rank-1 styling only applies to Roster Power — "league
   * champion" is a Roster Power concept, so other metrics (e.g. youngest
   * roster for Age) just get the plain rank pill instead of a misleading
   * trophy. */
  showTrophy: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: (item: TeamRow) => void;
  /** Opens the manager profile (Manager Tendencies). */
  onOpenProfile: (item: TeamRow) => void;
}) {
  const isChampion = showTrophy && item.metricRank === 1;
  const rankPercentile = percentileFromRank(item.metricRank, rankedTeamCount);
  // League #1 keeps the same premium/gold hue as an award badge instead of
  // the percentile ramp — a leaderboard's top spot should read as "the"
  // rank at a glance. Every other rank uses the shared percentile color
  // ramp (§27) so a bottom-of-the-league team reads as weak (red/amber)
  // and a near-top team reads as strong (green), not one flat accent color
  // regardless of where in the pack it actually sits.
  const rankColor = isChampion ? colors.premium : percentileColor(rankPercentile, colors);

  return (
    <PressableScale
      onPress={() => onPress(item)}
      style={[
        styles.row,
        isFirst && styles.rowFirst,
        isLast && styles.rowLast,
        !isLast && styles.rowDivider,
        item.isMine && styles.rowMine,
      ]}
    >
      <TeamAvatar avatarId={item.avatarId} name={item.teamName} size={36} style={styles.avatar} />
      <View style={styles.ownerGroup}>
        <View style={styles.nameRow}>
          <AppText style={styles.owner} numberOfLines={1}>
            {item.teamName}
          </AppText>
          {item.isMine ? (
            <ToneBadge label="You" color={colors.accent} textColor={colors.onAccent} solid />
          ) : null}
        </View>
        {item.recordLabel ? <AppText style={styles.record}>{item.recordLabel}</AppText> : null}
        {item.archetypeLabel ? (
          <View style={styles.archetypeBadge}>
            <AppText style={styles.archetypeBadgeText} numberOfLines={1}>
              {item.archetypeLabel}
            </AppText>
          </View>
        ) : null}
        {item.tradeTendency || item.signalBadges.length > 0 ? (
          <View style={styles.signalBadgeWrap}>
            {item.tradeTendency ? (
              <View style={styles.tendencyRow}>
                <Ionicons
                  name={item.tradeTendency === 'Seller' ? 'trending-down' : 'trending-up'}
                  size={11}
                  color={item.tradeTendency === 'Seller' ? colors.accentSoft : colors.accent}
                />
                <AppText
                  style={[
                    styles.tendencyText,
                    { color: item.tradeTendency === 'Seller' ? colors.accentSoft : colors.accent },
                  ]}
                  numberOfLines={1}
                >
                  Real history of {item.tradeTendency === 'Seller' ? 'selling' : 'buying'}
                </AppText>
              </View>
            ) : null}
            {item.signalBadges.map((label) => {
              const visual = TEAM_BADGE_VISUALS[label];
              if (!visual) return null;
              const color = toneColor(visual.tone, colors);
              return (
                <View key={label} style={styles.tendencyRow}>
                  <Ionicons name={visual.icon} size={11} color={color} />
                  <AppText style={[styles.tendencyText, { color }]} numberOfLines={1}>
                    {label}
                  </AppText>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
      <PressableScale
        onPress={() => onOpenProfile(item)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${item.teamName} manager profile`}
        style={{ paddingHorizontal: spacing.xs }}
      >
        <Icon name="info" size="md" color={colors.textSecondary} />
      </PressableScale>
      {item.metricRank != null ? (
        <View style={[styles.rankPill, isChampion && styles.rankPillFirst, { borderColor: `${rankColor}80` }]}>
          {isChampion ? (
            <Ionicons name="trophy" size={13} color={rankColor} style={styles.rankTrophy} />
          ) : (
            <AppText style={styles.rankLabel}>{pillLabel}</AppText>
          )}
          <AppText style={[styles.rankValue, { color: rankColor }]}>{formatRank(item.metricRank, item.metricRankTied)}</AppText>
          {item.metricDetail ? (
            <AppText style={styles.rankDetail} numberOfLines={1}>
              {item.metricDetail}
            </AppText>
          ) : null}
        </View>
      ) : (
        <View style={styles.countPill}>
          <AppText style={styles.count}>{item.playerIds.length}</AppText>
        </View>
      )}
    </PressableScale>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  topSection: { backgroundColor: 'transparent' },
  contentArea: { flex: 1 },
  list: { backgroundColor: 'transparent' },
  listContent: { padding: spacing.lg },
  infoNoteWrap: { marginBottom: spacing.md, gap: spacing.md },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  titleSwitch: { flexBasis: 212, flexShrink: 1, minWidth: 150 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  // Continuous grouped surface with internal dividers (Magna Carta §12)
  // instead of a separately-bordered, separately-shadowed card per team —
  // every team is a peer row in one leaderboard, not N independent modules.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.glass,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderLeftWidth: StyleSheet.hairlineWidth * 1.5,
    borderRightWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  },
  rowFirst: { borderTopWidth: StyleSheet.hairlineWidth * 1.5, borderTopLeftRadius: radii.md, borderTopRightRadius: radii.md },
  rowLast: { borderBottomWidth: StyleSheet.hairlineWidth * 1.5, borderBottomLeftRadius: radii.md, borderBottomRightRadius: radii.md },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  // The user's own row gets a cyan left rail + faint tint — the same
  // badge-tint token used elsewhere for cyan emphasis (§14: cyan reserved
  // for selection/important-module cues), not a page-specific color.
  rowMine: {
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    backgroundColor: colors.badgeBackground,
  },
  avatar: { marginRight: spacing.sm },
  ownerGroup: { flex: 1, marginRight: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  owner: { fontSize: FS.titleSm, fontWeight: '500', color: colors.textPrimary, marginRight: spacing.sm, flexShrink: 1 },
  record: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2 },
  archetypeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.badgeBackground,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    marginTop: spacing.xs,
  },
  archetypeBadgeText: { fontSize: FS.caption, fontWeight: '700', color: colors.badgeText },
  // Wraps every real-signal row (trade tendency + team_badges) so a team
  // with several badges at once (e.g. "Highly Active" + "Pick Hoarder")
  // flows them onto a second line instead of clipping or overlapping.
  signalBadgeWrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: 2, marginTop: 3 },
  tendencyRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tendencyText: { fontSize: FS.caption, fontWeight: '600' },
  rankPill: {
    backgroundColor: colors.glassInset, // a tint over the glass row, not the opaque page colour (a black box)
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    minWidth: 52,
  },
  rankLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.4,
  },
  rankValue: { fontSize: FS.bodyLg, fontWeight: '700' },
  rankDetail: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary, marginTop: 1 },
  // League #1 gets the same premium/gold hue as an award badge instead of
  // the standard accent — a leaderboard's top spot should read as "the"
  // rank at a glance, not just another pill in the same color scheme as
  // the rest of the pack.
  rankPillFirst: { backgroundColor: `${colors.accent}1F` },
  rankTrophy: { marginBottom: 1 },
  countPill: {
    backgroundColor: colors.glassInset,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    minWidth: 28,
    alignItems: 'center',
  },
  count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
  error: { color: colors.danger, textAlign: 'center' },
  });
}
