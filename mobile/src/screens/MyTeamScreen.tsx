import { TERMS } from '../lib/terms';
import React, { useCallback, useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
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
import { buildTeamStatusHeader, ordinalRank } from '../lib/statusHeader';
import { isActionableLineupIssue } from '../lib/lineupLock';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import PlayerAccordionRow, { usePlayerAccordion } from '../components/PlayerAccordionRow';
import { badgeFromInjury } from '../lib/playerBadges';
import { SkeletonCard, SkeletonRows } from '../components/Skeleton';
import SegmentedTabBar from '../components/SegmentedTabBar';
import { TeamArchetypeRead, hasArchetypeRead } from '../components/TeamAnalysisPanel';
import ToneBadge from '../components/ToneBadge';
import ValuesCredit from '../components/ValuesCredit';
import { buildRosterBasis } from '../lib/rosterBasis';
import { lineupRole } from '../lib/computedSurface';
import { api, type KeeperPlayerInfo, type KeepersResponse, type LineupPlayer, type TeamRanking } from '../lib/api';
import { buildRosterComposition, buildTeamAnalysisRows } from '../lib/myTeamAnalysis';
import { buildLineupFaces, buildStrengthTiles, lineupHealth, needActionLabel, summarizeGroup, valueSplitLine } from '../lib/myTeamCompact';
import { FaceStack, LineupFaces, PositionStrength, RankBarsModule, TeamHeroCompact, ValueSplit, type HeroChip } from '../components/MyTeamCompact';
import { ExpandRow, ExpandRowGroup } from '../components/ExpandRow';
import Button from '../components/Button';
import { toUserErrorMessage } from '../lib/errorMessages';
import { lineupStatusLabel, openSlotsMessage } from '../lib/lineupAvailability';
import { useOrbClearance } from '../lib/orbLayout';
import { formatRank, percentileFromRank, rankFill } from '../lib/percentile';
import { queryKeys } from '../lib/queryKeys';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';
import { openInsight } from '../lib/insightNav';
import type { InsightKey } from '../lib/insightLinks';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';

type Props = NativeStackScreenProps<RootStackParamList, 'MyTeam'>;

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

export default function MyTeamScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const accordion = usePlayerAccordion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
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
  // Best-effort: per-position room statuses for the position tiles.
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

  const open = (key: InsightKey) => () => openInsight(navigation.navigate as never, key, leagueId, leagueName);
  const rank = (value: number | null | undefined, tied: boolean | undefined) => (value != null ? formatRank(value, Boolean(tied)) : '—');
  const record = myTeam ? `${myTeam.wins ?? 0}-${myTeam.losses ?? 0}${myTeam.ties ? `-${myTeam.ties}` : ''}` : '—';
  const showFranchise = needsQuery.data?.ok ? needsQuery.data.show_franchise_construction !== false : true;
  const heroChips: HeroChip[] = [
    { key: 'record', label: 'Record', value: record, onPress: open('record') },
    ...(showFranchise && myTeam
      ? [
          ...(myTeam.draft_capital_rank != null ? [{ key: 'draft', label: 'Draft capital', value: rank(myTeam.draft_capital_rank, myTeam.draft_capital_rank_tied), onPress: open('draft_capital') }] : []),
          { key: 'long-term', label: TERMS.longTerm, value: rank(myTeam.franchise_rank, myTeam.franchise_rank_tied), onPress: open('franchise') },
        ]
      : [{ key: 'season', label: TERMS.thisSeason, value: rank(myTeam?.power_rank, myTeam?.power_rank_tied), onPress: open('power') }]),
  ].slice(0, 3);
  const rankBars = [
    { key: 'power', label: TERMS.thisSeason, value: rank(myTeam?.power_rank, myTeam?.power_rank_tied), fill: rankFill(myTeam?.power_rank, leagueSize), onPress: open('power') },
    { key: 'starter', label: 'Starters', value: rank(myTeam?.starter_rank, myTeam?.starter_rank_tied), fill: rankFill(myTeam?.starter_rank, leagueSize), onPress: open('starter') },
    { key: 'bench', label: 'Bench', value: rank(myTeam?.bench_rank, myTeam?.bench_rank_tied), fill: rankFill(myTeam?.bench_rank, leagueSize), onPress: open('bench') },
  ];

  const valuePercentile = myTeam && leagueSize >= 4 ? percentileFromRank(myTeam.power_rank, leagueSize) : null;
  // Only the ring is taken from the shared status model; the hero is drawn compact (lineup health lives in the lineup section).
  const heroRing = buildTeamStatusHeader({
    teamValue: '',
    valuePercentile,
    valueRank: myTeam?.power_rank ?? null,
    leagueSize: leagueSize > 0 ? leagueSize : null,
    context: null,
    openSlots: 0,
    flaggedStarters: 0,
    injuredStarters: 0,
    attention: [],
    hrefs: { lineup: 'Matchup' },
  }).ring;
  const heroContext = [
    valuePercentile != null && myTeam ? `${ordinalRank(myTeam.power_rank ?? 0)} of ${leagueSize}` : null,
    !bestBall && startersValue > 0 ? `Starters ${Math.round(startersValue).toLocaleString()}` : null,
  ]
    .filter(Boolean)
    .join(' \u00b7 ');
  const outlook = myTeam ? myTeam.archetype_label || myTeam.strategy_label : null;

  const needs = needsQuery.data?.ok ? needsQuery.data : null;
  const tiles = buildStrengthTiles(analysisRows, [...rawStarters, ...rawBench]);
  const bigNeed = needs?.biggest_need?.value ?? '';
  const needPosition = /^[A-Za-z]{1,3}$/.test(bigNeed) ? bigNeed.toUpperCase() : (needs?.weaknesses[0] ?? null);
  const needLabel = needs && needs.weaknesses.length > 0 ? needActionLabel(needPosition) ?? 'Find a waiver add' : null;

  const flaggedStarters = bestBall ? 0 : starters.filter((p) => isActionableLineupIssue(p)).length;
  const health = lineupHealth(bestBall ? 0 : (myTeamData?.open_slots ?? []).length, flaggedStarters);
  const openSlotsText = !bestBall ? openSlotsMessage(myTeamData?.open_slots) : null;
  const groups = rosterTabs.filter((t) => t.key !== 'starters' || bestBall).map((t) => ({ tab: t, summary: summarizeGroup(t.key, t.label, t.players) }));
  const colorFor = (key: string) => (key === 'bench' ? colors.textSecondary : key === 'ir' ? colors.warning : key === 'taxi' ? colors.success : colors.accent);

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
        <PageFamilyTabs family="team" active="roster" leagueId={leagueId} leagueName={leagueName} padded={false} />
        {myTeamData?.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={myTeamData.sleeper_data_as_of} /> : null}

        <TeamHeroCompact ring={heroRing} archetype={outlook} value={teamValue > 0 ? Math.round(teamValue).toLocaleString() : '\u2014'} context={heroContext || null} chips={heroChips} />

        {tiles.length > 0 ? (
          <PositionStrength
            tiles={tiles}
            need={needPosition}
            primary={needLabel ? { label: needLabel, onPress: () => navigation.navigate('Waivers', { leagueId, leagueName }) } : null}
            onTrade={() => navigation.navigate('Trades', { leagueId, leagueName })}
            needsModel={needs?.needs_model ?? null}
            onOpenPlayer={(p) => {
              const full = [...rawStarters, ...rawBench].find((x) => x.player_id === p.player_id);
              if (full) goToPlayer(full);
            }}
          />
        ) : null}

        {bestBall && myTeamData?.lineup_advice_message ? (
          <AppText style={styles.bestBallNote}>{myTeamData.lineup_advice_message}</AppText>
        ) : null}

        {!bestBall ? (
          <LineupFaces
            faces={buildLineupFaces(starters)}
            title={myTeamData?.week ? `Week ${myTeamData.week} lineup` : 'Lineup'}
            health={health}
            onOpen={(p) => {
              const full = starters.find((x) => x.player_id === p.player_id);
              if (full) goToPlayer(full);
            }}
            notes={
              <>
                {openSlotsText ? <AppText style={[styles.disclaimer, { color: colors.warning, marginBottom: 0 }]}>{openSlotsText}</AppText> : null}
                {flaggedStarters > 0 ? <Button label="Fix lineup" size="sm" variant="accentOutline" onPress={() => navigation.navigate('Matchup', { leagueId, leagueName })} /> : null}
              </>
            }
          />
        ) : null}

        {/* Bench / IR / Taxi / IDP and Keepers as one grouped list: face stack + value chip, opening into the full rows. */}
        <ExpandRowGroup accent={colors.accent} testID="roster-groups">
          {[
            ...groups.map(({ tab, summary }) => {
              const emptyText = tab.key === 'starters' ? 'No suggested starters yet.' : 'Nobody here yet.';
              return (
                <ExpandRow
                  key={tab.key}
                  testID={`roster-group-${tab.key}`}
                  label={`${tab.label}, ${summary.count} players`}
                  leading={summary.faces.length > 0 ? <FaceStack players={summary.faces} extra={summary.extra} /> : undefined}
                  icon={summary.faces.length === 0 ? 'roster' : undefined}
                  title={`${tab.label} \u00b7 ${summary.count}`}
                  value={summary.value > 0 ? Math.round(summary.value).toLocaleString() : undefined}
                >
                  {tab.players.length === 0 ? (
                    <AppText style={styles.rosterEmpty}>{emptyText}</AppText>
                  ) : (
                    <View>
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
                    </View>
                  )}
                </ExpandRow>
              );
            }),
            ...(keepers && (keepers.candidates ?? []).length > 0 ? [<KeeperCandidatesRow key="keepers" keepers={keepers} leagueId={leagueId} />] : []),
            ...(guillotineQuery.data?.ok && guillotineQuery.data.league_type_override !== undefined
              ? [
                  <PressableScale key="league-settings" style={styles.settingsRow} onPress={() => navigation.navigate('More', { leagueId, leagueName })} accessibilityRole="link" accessibilityLabel="League settings, open in Account" testID="league-settings">
                    <AppText style={styles.linkRowText}>League settings</AppText>
                    <AppText style={styles.linkRowText}>{'Account \u2192'}</AppText>
                  </PressableScale>,
                ]
              : []),
          ]}
        </ExpandRowGroup>
        {composition.length > 1 ? <ValueSplit segments={composition} line={valueSplitLine(composition)} colorFor={colorFor} /> : null}

        <RankBarsModule bars={rankBars} footer={myTeam && hasArchetypeRead(myTeam) ? <TeamArchetypeRead team={myTeam} onOpenAge={open('age')} /> : undefined} />
        <ValuesCredit freshness={['values', 'injuries']} />
      </ScrollView>
    </View>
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
      positionRank={isTeamDefense ? null : player.position_rank}
      ppg={isTeamDefense ? null : player.ppg}
      role={lineupRole(player)}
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

/** Keep-or-cut candidates ranked by estimated surplus (keeper leagues only), as a row of the grouped list. */
function KeeperCandidatesRow({ keepers, leagueId }: { keepers: KeepersResponse; leagueId: string }) {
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
  tabBar: { marginBottom: spacing.md },
  skeletonList: { padding: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm },
  analysisRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  analysisStatus: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 6 },
  roomMeter: { flexDirection: 'row', gap: 4, width: '100%', maxWidth: 144 },
  roomMeterSegment: { flex: 1, height: 6, borderRadius: 3 },
  analysisBody: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20, paddingBottom: spacing.sm },
  analysisNotes: { marginTop: spacing.sm },
  compBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', marginBottom: spacing.md },
  compLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  compLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compDot: { width: 8, height: 8, borderRadius: 4 },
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
  sectionTotal: { fontSize: FS.caption, fontWeight: '700', color: colors.accent, letterSpacing: 0.4 },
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
  valueLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.4 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  linkRowText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  notice: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  bestBallNote: { color: colors.textSecondary, lineHeight: 20, marginBottom: spacing.md },
  error: { color: colors.danger, textAlign: 'center' },
  });
}
