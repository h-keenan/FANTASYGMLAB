import { percentColor, toneColor as sharedToneColor } from '../lib/verdictToneTheme';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { usePullRefresh } from '../lib/usePullRefresh';
import { useLatestGate } from '../lib/useLatestGate';
import { useValuationLens } from '../context/ValuationLensContext';
import type { ValuationLens } from '../lib/api';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from '../components/AppText';
import ProgressiveRows from '../components/ProgressiveRows';
import FreshnessLabel from '../components/FreshnessLabel';
import { SkeletonList, SkeletonPage } from '../components/Skeleton';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import GridBackground from '../components/GridBackground';
import Input from '../components/Input';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import PremiumLock from '../components/PremiumLock';
import SectionHeading from '../components/SectionHeading';
import PageFamilyTabs from '../components/PageFamilyTabs';
import PageControlRow, { ViewTabs } from '../components/PageControlRow';
import TeamNameLink from '../components/TeamNameLink';
import TeamAvatar from '../components/TeamAvatar';
import ToneBadge from '../components/ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  api,
  type GamesPickemMatchup,
  type GamesPickemResponse,
  type GamesSeasonSimResponse,
  type GamesWhatIfResponse,
  type RankedPlayer,
} from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { PLAYER_SEARCH_MAX_RESULTS, useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import {
  formatDelta,
  formatOdds,
  formatTitleOdds,
  gamesReasonAction,
  gamesReasonMessage,
  PICKEM_PHASE_LABEL,
  recordLabel,
  seedChangeLabel,
  titleOddsUnavailableMessage,
  whatIfSummary,
  whatIfTone,
  withPick,
} from '../lib/gamesPresentation';
import { useOrbClearance } from '../lib/orbLayout';
import { percentileColor } from '../lib/percentile';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { PAGE_TOP_GAP, radii, spacing, type ThemeColors, FS } from '../theme';
import GlassCard from '../components/GlassCard';
import { TERMS } from '../lib/terms';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { usePlanVersion } from '../lib/planChange';

type Props = NativeStackScreenProps<RootStackParamList, 'Games'>;
type Tab = 'sim' | 'pickem';

const MAX_PLAYERS = 3;

/**
 * Games: the Season Simulator (the shared playoff-odds Monte Carlo plus a
 * Premium what-if) and a weekly Pick'em inside the user's own league.
 * Mirrors web-next's GamesContent; every number comes from modules/games.py.
 */
export default function GamesScreen({ route, navigation }: Props) {
  const { leagueId, leagueName, tab: requestedTab } = route.params;
  const headerHeight = useHeaderHeight();
  const orbClearance = useOrbClearance();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [tab, setTab] = useState<Tab>(requestedTab ?? 'sim');
  // Picked from the GM orb while Games is already open.
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);

  useScreenHeaderTitle(navigation, 'Games', leagueName);
  const refreshRef = useRef<(() => Promise<unknown>) | null>(null);
  const pull = usePullRefresh(() => refreshRef.current?.());

  return (
    <View style={[styles.root, { paddingTop: headerHeight }]}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: orbClearance }]} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} />}>
        <PageFamilyTabs family="league" active="games" leagueId={leagueId} leagueName={leagueName} padded={false} />
        <PageControlRow testID="games-controls">
          <ViewTabs<string>
            options={[TERMS.whatIfSimulator, "Pick'em"]}
            value={tab === 'pickem' ? "Pick'em" : TERMS.whatIfSimulator}
            onChange={(label) => setTab(label === "Pick'em" ? 'pickem' : 'sim')}
            testID="games-view-select"
          />
        </PageControlRow>
        {tab === 'sim' ? (
          <SeasonSim leagueId={leagueId} colors={colors} styles={styles} navigation={navigation} refreshRef={refreshRef} />
        ) : (
          <Pickem leagueId={leagueId} colors={colors} styles={styles} navigation={navigation} refreshRef={refreshRef} />
        )}
      </ScrollView>
    </View>
  );
}

type Shared = {
  leagueId: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  navigation: Props['navigation'];
  /** The page's pull to refresh calls whatever the active tab registers here. */
  refreshRef: React.MutableRefObject<(() => Promise<unknown>) | null>;
};

function ReasonState({ reason, navigation }: { reason: string; navigation: Props['navigation'] }) {
  const toAccount = gamesReasonAction(reason) === 'account';
  return (
    <EmptyState
      icon="game-controller-outline"
      title={gamesReasonMessage(reason)}
      actionLabel={toAccount ? 'Open Account' : 'Back to Home'}
      onPressAction={() => navigation.navigate(toAccount ? 'More' : 'Home')}
    />
  );
}

function SeasonSim({ leagueId, colors, styles, navigation, refreshRef }: Shared) {
  // What is held belongs to one league and lens: another league's or lens's odds are never shown under this one (a new key reads as loading).
  const [held, setHeld] = useState<{ key: string; data: GamesSeasonSimResponse } | null>(null);
  const [heldError, setHeldError] = useState<{ key: string; message: string } | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const { lens, lensReady } = useValuationLens(leagueId);
  const gate = useLatestGate();
  // A purchase made anywhere re-reads the simulator, so a Pro lock clears without leaving the screen.
  const planVersion = usePlanVersion();
  const key = `${leagueId}|${lens}`;
  const data = held?.key === key ? held.data : null;
  const error = heldError?.key === key ? heldError.message : null;
  // Pull to refresh re-reads quietly: the simulation on screen stays until the new answer lands (or the read fails). A newer read retires this one's answer.
  refreshRef.current = () => {
    const isCurrent = gate.begin();
    return api.getGamesSeasonSim(leagueId, { lens }).then(
      (next) => { if (isCurrent()) { setHeldError(null); setHeld({ key, data: next }); } },
      (err) => { if (isCurrent()) setHeldError({ key, message: toUserErrorMessage(err, 'Could not refresh the simulator.') }); },
    );
  };

  useEffect(() => {
    if (!lensReady) return undefined;
    const isCurrent = gate.begin();
    setHeldError(null);
    api
      .getGamesSeasonSim(leagueId, { lens })
      .then((result) => {
        if (isCurrent()) setHeld({ key, data: result });
      })
      .catch((err) => {
        if (isCurrent()) setHeldError({ key, message: toUserErrorMessage(err, 'Could not load the simulator.') });
      });
    return () => gate.cancel();
    // `key` is leagueId + lens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, lens, lensReady, reloadToken, gate, planVersion]);

  if (error && !data) return <ErrorState title="Couldn't load the simulator" message={error} onRetry={() => setReloadToken((n) => n + 1)} />;
  if (!data) return <SkeletonPage label="Games" layout="cards" family="league" />;
  if (data.reason || !data.my_team) return <ReasonState reason={data.reason || 'unavailable'} navigation={navigation} />;

  const mine = data.my_team;
  const status = mine.clinched ? 'Clinched' : mine.eliminated ? 'Eliminated' : null;
  const titleAvailable = data.title_odds?.available === true && mine.title_probability != null;
  return (
    <View style={styles.section}>
      {error ? <RefreshFailedStrip onRetry={() => setReloadToken((n) => n + 1)} /> : null}
      {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} /> : null}
      <GlassCard open style={styles.card}>
        <View>
          <AppText style={[styles.bigOdds, { color: percentColor(colors, mine.playoff_probability) }]}>
            {formatOdds(mine.playoff_probability)}
          </AppText>
          <AppText style={styles.muted}>Playoff odds</AppText>
        </View>
        {titleAvailable ? (
          <View>
            <AppText style={[styles.metric, { color: percentColor(colors, mine.title_probability!) }]}>
              {formatTitleOdds(mine.title_probability)}
            </AppText>
            <AppText style={styles.muted}>Title odds</AppText>
          </View>
        ) : null}
        <View style={styles.alignEnd}>
          <AppText style={styles.muted}>
            Proj {mine.median_final_wins}-{mine.median_final_losses}
          </AppText>
          <AppText style={styles.muted}>Seed #{mine.median_seed}</AppText>
          {status ? <ToneBadge label={status} color={mine.clinched ? colors.success : colors.textSecondary} /> : null}
        </View>
      </GlassCard>
      <AppText style={styles.note} testID="games-odds-note">
        {data.weeks_remaining === 0
          ? 'No games left. These are final results.'
          : `${data.weeks_remaining ?? ''} weeks left, your real schedule and Roster Power.`}
        {!titleAvailable ? ` ${titleOddsUnavailableMessage(data.title_odds?.reason)}` : ''}
      </AppText>

      <WhatIf key={key} leagueId={leagueId} lens={lens} data={data} colors={colors} styles={styles} navigation={navigation} />

      <SectionHeading title="League playoff odds" caption="Same simulation for every team." />
      <GlassCard open style={styles.card2}>
        {data.teams.map((team, index) => (
          <View key={team.roster_id} style={[styles.teamRow, team.mine && styles.teamRowMine, index > 0 && styles.divider]}>
            <AppText style={styles.rank}>{index + 1}</AppText>
            <TeamNameLink leagueId={leagueId} rosterId={team.roster_id} name={team.team_name} avatarId={team.avatar_url} showAvatar avatarSize={32} fill>
              <View>
                <AppText style={styles.teamName}>{team.team_name}</AppText>
                <AppText style={styles.muted}>
                  {team.record_label ? `${team.record_label} · ` : ''}Seed #{team.median_seed}
                  {titleAvailable && team.title_probability != null ? ` · Title ${formatTitleOdds(team.title_probability)}` : ''}
                </AppText>
              </View>
            </TeamNameLink>
            <AppText style={[styles.metric, { color: percentColor(colors, team.playoff_probability) }]}>
              {formatOdds(team.playoff_probability)}
            </AppText>
          </View>
        ))}
      </GlassCard>
    </View>
  );
}

function WhatIf({ leagueId, lens, data, colors, styles }: Omit<Shared, 'refreshRef' | 'navigation'> & { navigation?: Shared['navigation']; lens: ValuationLens; data: GamesSeasonSimResponse }) {
  const [drops, setDrops] = useState<string[]>([]);
  const [adds, setAdds] = useState<RankedPlayer[]>([]);
  const [search, setSearch] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GamesWhatIfResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runGate = useLatestGate();

  const rosterIds = useMemo(() => new Set(data.roster.map((p) => p.player_id)), [data.roster]);

  // Server-side search over the whole league pool, not the top-300 rankings window.
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchState = useLeaguePlayerSearchState(leagueId, lens, search, { attempt: searchAttempt });
  const searchMatches = searchState.players;
  const matches = useMemo(() => {
    const taken = new Set(adds.map((p) => p.player_id));
    return searchMatches
      .filter((p) => !rosterIds.has(p.player_id) && !taken.has(p.player_id))
      .slice(0, PLAYER_SEARCH_MAX_RESULTS);
  }, [searchMatches, adds, rosterIds]);

  // A result belongs to the exact drop/add set it was run for: any change clears it, never leaving old odds beside a new set.
  useEffect(() => {
    runGate.cancel();
    setResult(null);
    setError(null);
    setRunning(false);
  }, [drops, adds, runGate]);

  if (!data.is_premium) {
    return (
      <PremiumLock
        title={data.upsell?.title ?? 'See how a move changes your season'}
        cta={data.upsell?.cta}
        description={
          data.upsell?.body ?? 'Add or drop players and see the change in your playoff odds before you make the move.'
        }
        feature="games_what_if"
        previewKey="what_if"
      />
    );
  }

  const toggleDrop = (id: string) =>
    setDrops((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : current.length < MAX_PLAYERS ? [...current, id] : current,
    );

  const run = () => {
    const isCurrent = runGate.begin();
    setRunning(true);
    setError(null);
    api
      .postGamesWhatIf(leagueId, { add: adds.map((p) => p.player_id), drop: drops }, { lens })
      .then((response) => { if (isCurrent()) setResult(response); })
      .catch((err) => { if (isCurrent()) setError(toUserErrorMessage(err, 'Could not run the what-if.')); })
      .finally(() => { if (isCurrent()) setRunning(false); });
  };

  const change = result?.change;
  const tone = change ? whatIfTone(change) : 'neutral';
  const toneColor = tone === 'positive' ? colors.success : tone === 'negative' ? sharedToneColor(colors, 'negative') : colors.textTertiary;
  return (
    <View style={styles.section}>
      <SectionHeading title="What if (Pro)" caption={`Up to ${MAX_PLAYERS} players on each side.`} />
      <GlassCard open style={styles.card2}>
        <AppText style={styles.label}>DROP</AppText>
        <ProgressiveRows items={data.roster} rowHeight={64} renderItem={(player) => (
          <PlayerIdentityRow
            key={player.player_id}
            playerId={player.player_id}
            name={player.name}
            position={player.position}
            team={player.team}
            tier={player.tier}
            injuryLabel={player.injury_status}
            trailingExtra={
              drops.includes(player.player_id) ? <ToneBadge label="Dropping" color={colors.accent} size="xs" /> : null
            }
            onPress={() => toggleDrop(player.player_id)}
          />
        )} />
      </GlassCard>
      <GlassCard open style={styles.card2}>
        <AppText style={styles.label}>ADD</AppText>
        {adds.map((player) => (
          <PlayerIdentityRow
            key={player.player_id}
            playerId={player.player_id}
            name={player.name}
            position={player.position}
            team={player.team}
            tier={player.tier}
            injuryLabel={player.injury_status}
            trailingExtra={<ToneBadge label="Remove" color={colors.danger} size="xs" />}
            onPress={() => setAdds((c) => c.filter((p) => p.player_id !== player.player_id))}
          />
        ))}
        {adds.length < MAX_PLAYERS ? (
          <>
            <Input
              accessibilityLabel="Search players to add"
              placeholder="Search players to add"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
            />
            {searchState.pending ? <SkeletonList label="matching players" count={2} /> : null}
            {searchState.failed ? (
              <RefreshFailedStrip text="Couldn't search every player." onRetry={() => setSearchAttempt((n) => n + 1)} testID="games-search-failed" />
            ) : null}
            {matches.map((player) => (
              <PlayerIdentityRow
                key={player.player_id}
                playerId={player.player_id}
                name={player.name}
                position={player.position}
                team={player.team}
                tier={player.tier}
                injuryLabel={player.injury_status}
                trailingExtra={<ToneBadge label="Add" color={colors.accent} size="xs" />}
                onPress={() => {
                  setAdds((c) => [...c, player]);
                  setSearch('');
                }}
              />
            ))}
          </>
        ) : null}
      </GlassCard>
      <Button
        label="Run what-if"
        onPress={run}
        disabled={(adds.length === 0 && drops.length === 0) || running}
        loading={running}
      />
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
      {result?.reason ? <ReasonText reason={result.reason} styles={styles} /> : null}
      {result && !result.reason && change && result.baseline && result.scenario ? (
        <GlassCard open style={styles.card2}>
          <View style={styles.rowBetween}>
            <AppText style={styles.muted}>
              {formatOdds(result.baseline.playoff_probability)} {'->'}{' '}
              <AppText style={[styles.metric, { color: toneColor }]}>{formatOdds(result.scenario.playoff_probability)}</AppText>
            </AppText>
            <ToneBadge label={`${formatDelta(change.playoff_probability)} pts`} color={toneColor} />
          </View>
          <AppText style={styles.body}>{whatIfSummary(change)}</AppText>
          <AppText style={styles.muted}>
            Proj {result.scenario.median_final_wins}-{result.scenario.median_final_losses} · {seedChangeLabel(change.median_seed)}
          </AppText>
          {(result.factors ?? []).map((factor) => (
            <View key={factor.label} style={styles.rowBetween}>
              <AppText style={styles.muted}>{factor.label}</AppText>
              <AppText style={styles.factor}>{factor.detail}</AppText>
            </View>
          ))}
        </GlassCard>
      ) : null}
    </View>
  );
}

function ReasonText({ reason, styles }: { reason: string; styles: ReturnType<typeof createStyles> }) {
  return <AppText style={styles.muted}>{gamesReasonMessage(reason)}</AppText>;
}

function Pickem({ leagueId, colors, styles, navigation, refreshRef }: Shared) {
  const [data, setData] = useState<GamesPickemResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingWeek, setLoadingWeek] = useState(false);
  // One ticket per week read: fast Prev/Next taps can only ever land the newest answer.
  const gate = useLatestGate();

  const load = useCallback(
    (week?: number) => {
      const isCurrent = gate.begin();
      setError(null);
      setLoadingWeek(true);
      return api
        .getGamesPickem(leagueId, week)
        .then((result) => {
          if (isCurrent()) setData(result);
        })
        .catch((err) => {
          if (isCurrent()) setError(toUserErrorMessage(err, "Could not load Pick'em."));
        })
        .finally(() => {
          if (isCurrent()) setLoadingWeek(false);
        });
    },
    [leagueId, gate],
  );
  refreshRef.current = () => load(data?.week ?? undefined);

  useEffect(() => {
    load();
  }, [load]);

  // A failed week read keeps the page you were on (note + retry below); the error page is only for a first load with nothing to show.
  if (error && data === null) return <ErrorState title="Couldn't load Pick'em" message={error ?? ''} onRetry={() => load()} />;
  if (!data) return <SkeletonPage label="Pick'em" layout="cards" family="league" />;
  if (!data.available) {
    return (
      <EmptyState
        icon="game-controller-outline"
        title="Pick'em is not open yet"
        subtitle="Check back soon."
        actionLabel="Back to Home"
        onPressAction={() => navigation.navigate('Home')}
      />
    );
  }
  if (data.reason || !data.matchups || data.week == null) {
    return <ReasonState reason={data.reason || 'unavailable'} navigation={navigation} />;
  }

  const week = data.week;
  const phase = data.phase ?? 'final';
  const weeks = data.weeks ?? [];
  const index = weeks.indexOf(week);

  const pick = (matchup: GamesPickemMatchup, rosterId: string) => {
    if (phase !== 'open') return;
    setSaveError(null);
    setData((current) =>
      current && current.matchups
        ? { ...current, matchups: withPick(current.matchups, matchup.matchup_id, rosterId) }
        : current,
    );
    api
      .postGamesPick(leagueId, { week, matchup_id: matchup.matchup_id, roster_id: rosterId })
      .then((response) => {
        if (!response.ok) {
          setSaveError(response.reason === 'locked' ? 'This week just locked.' : 'Could not save that pick.');
          load(week);
        }
      })
      .catch(() => {
        setSaveError('Could not save that pick.');
        load(week);
      });
  };

  return (
    <View style={styles.section}>
      {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} /> : null}
      <SectionHeading title={`Week ${week}`} caption={`${data.season ? `Season ${data.season}. ` : ''}Pick winners before the week starts. No money, just bragging rights.`} />
      <View style={styles.rowBetween}>
        <Button label="Prev" variant="secondary" loading={loadingWeek} disabled={index <= 0 || loadingWeek} onPress={() => load(weeks[index - 1])} />
        <View style={styles.alignEnd}>
          <ToneBadge
            label={PICKEM_PHASE_LABEL[phase]}
            color={phase === 'open' ? colors.success : phase === 'locked' ? colors.violet : colors.textTertiary}
          />
          <AppText style={styles.muted}>Your picks {recordLabel(data.season_record)}</AppText>
        </View>
        <Button
          label="Next"
          variant="secondary"
          loading={loadingWeek}
          disabled={index < 0 || index >= weeks.length - 1 || loadingWeek}
          onPress={() => load(weeks[index + 1])}
        />
      </View>
      {error ? <RefreshFailedStrip onRetry={() => load(week)} /> : null}
      {saveError ? <AppText style={styles.error}>{saveError}</AppText> : null}
      {data.matchups.length === 0 ? (
        <EmptyState icon="calendar-outline" title="No matchups this week" />
      ) : (
        data.matchups.map((matchup) => (
          <GlassCard open key={matchup.matchup_id} style={styles.pickCard}>
            <View style={styles.pickRow}>
              {matchup.teams.map((team) => {
                const picked = matchup.my_pick === team.roster_id;
                const won = matchup.winner_roster_id === team.roster_id;
                return (
                  <PressableScale
                    key={team.roster_id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: picked, disabled: phase !== 'open' }}
                    disabled={phase !== 'open'}
                    onPress={() => pick(matchup, team.roster_id)}
                    style={[styles.pickTeam, picked && styles.pickTeamOn]}
                  >
                    {/* team-tap-exempt: a pick'em choice, tapping selects the winner (picker rule), not a profile link */}
                    <TeamAvatar avatarId={team.avatar_url} name={team.team_name} size={28} />
                    <View style={styles.pickText}>
                      <AppText style={styles.pickName}>
                        {team.team_name}
                      </AppText>
                      {phase !== 'open' ? (
                        <AppText style={[styles.pickPoints, won && { color: colors.successText }]}>{team.points.toFixed(1)}</AppText>
                      ) : null}
                    </View>
                  </PressableScale>
                );
              })}
            </View>
            {matchup.correct != null ? (
              <ToneBadge
                label={matchup.correct ? 'Correct' : 'Missed'}
                color={matchup.correct ? colors.success : colors.textSecondary}
              />
            ) : null}
          </GlassCard>
        ))
      )}

      <SectionHeading
        title="Pick'em leaderboard"
        caption={data.leaderboard_scope === 'you' ? 'Showing your picks only.' : 'League members who made picks.'}
      />
      {data.leaderboard && data.leaderboard.length > 0 ? (
        <GlassCard open style={styles.card2}>
          {data.leaderboard.map((row, i) => (
            <View key={row.roster_id} style={[styles.teamRow, row.mine && styles.teamRowMine, i > 0 && styles.divider]}>
              <AppText style={styles.rank}>{row.rank}</AppText>
              <TeamNameLink leagueId={leagueId} rosterId={row.roster_id} name={row.team_name} avatarId={row.avatar_url} showAvatar avatarSize={32} fill>
                <View>
                  <AppText style={styles.teamName}>{row.team_name}</AppText>
                  <AppText style={styles.muted}>{row.accuracy}%</AppText>
                </View>
              </TeamNameLink>
              <AppText style={[styles.metric, { color: percentileColor(row.accuracy, colors) }]}>
                {row.correct}/{row.graded}
              </AppText>
            </View>
          ))}
        </GlassCard>
      ) : (
        <EmptyState
          icon="trophy-outline"
          title="No graded picks yet"
          subtitle="Standings start once a week you picked is final."
        />
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' }, // the page background (navigation/screens.tsx) shows through
    content: { paddingHorizontal: spacing.lg, paddingTop: PAGE_TOP_GAP, paddingBottom: spacing.lg },
    note: { fontSize: FS.caption, color: colors.textTertiary },
    section: { gap: spacing.md },
    flex: { flex: 1 },
    card: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    card2: {
      gap: spacing.sm,
    },
    pickCard: { gap: spacing.xs, padding: spacing.xs },
    bigOdds: { fontSize: FS.display, fontWeight: '800' },
    alignEnd: { alignItems: 'flex-end', gap: 4 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    label: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1, color: colors.textTertiary },
    muted: { fontSize: FS.label, color: colors.textSecondary },
    body: { fontSize: FS.body, color: colors.textPrimary },
    factor: { fontSize: FS.label, color: colors.textPrimary },
    retryNote: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  error: { fontSize: FS.label, color: colors.danger },
    teamRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
    teamRowMine: { backgroundColor: colors.badgeBackground },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    rank: { width: 24, textAlign: 'center', fontSize: FS.bodySm, fontWeight: '800', color: colors.textTertiary },
    teamName: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
    metric: { fontSize: FS.bodyLg, fontWeight: '800' },
    // One card per matchup, both teams on ONE row (the shared matchup-row style): no inner bordered boxes; the picked team is a tint.
    pickRow: { flexDirection: 'row', gap: spacing.xs },
    pickTeam: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      minHeight: 44,
      borderRadius: radii.sm,
    },
    pickTeamOn: { backgroundColor: colors.badgeBackground },
    pickText: { flex: 1, minWidth: 0 },
    pickName: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    pickPoints: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  });
}
