import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import DeskBackdrop, { DESK_BOTTOM } from '../components/desk/DeskBackdrop';
import PhotoCard from '../components/desk/PhotoCard';
import { DeskHeader, DeskNote, DeskSkeleton, GameRail, Hero, LeaguesWindow, MovesPanel, PlayersPanel, StepsWindow, TodayButton, styles as deskStyles } from '../components/desk/DeskParts';
import { useAuth } from '../context/AuthContext';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { footerClearance } from '../lib/appFooter';
import { contentWidth, deskPictureLayout, heroMinHeight } from '../lib/deskLayout';
import { beginnerLeague, deskAvailability, deskHeadline, liveFeedNote, moveDestination, moveKindWord, movePlayer, movesToShow, deskMode, firstSteps, gameViews, leagueView, movesPanel, newEventsFor, playerViews, screenState, todayTarget, type DeskGameView, type FirstStep } from '../lib/deskView';
import { getLastLeague, setLastLeague } from '../lib/lastLeague';
import { lastUpdatedText } from '../lib/offlineToday';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { useMotion } from '../lib/useMotion';
import { useOffline } from '../lib/useOffline';
import { zoomRect, zoomX } from '../lib/zoom';
import { zoomFrame } from '../lib/zoomMath';
import { spacing } from '../theme';

/**
 * THE DESK, the app's home. Night stadium picture behind a headline about the one thing worth knowing, this week's NFL games,
 * your leagues, then Moves to make and Your players. Every window zooms into its full page (an existing page wherever one exists).
 *
 * Only real data: each part is hidden when the server has not got it (an older server answers 404), nothing is filled with zeros.
 * It draws from the last saved read at once, refreshes, and polls only while it is on screen, at the server's own hint.
 * Beginner mode shows one matchup, your players, NFL games and first steps; the switch is in Account settings, not here.
 */
export default function DeskScreen() {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useThemeMode();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const { reduced } = useMotion();
  const { session } = useAuth();
  const { level } = useExperienceLevel();
  const mode = deskMode(level);
  const beginner = mode === 'beginner';
  const state = useDeskState();
  const refreshAll = useDeskRefresh(['glance', 'moves', 'live'], { poll: true });
  const offline = useOffline();
  const [refreshing, setRefreshing] = useState(false);

  // "Now" for kickoff words; refreshed each minute while the Desk is mounted.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const { glance, moves, live } = state.snapshot;

  // The Today button opens the league used last (read again each time the Desk comes back into view).
  const [lastLeagueId, setLastLeagueId] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      let on = true;
      void getLastLeague().then((l) => on && setLastLeagueId(l?.leagueId ?? null));
      return () => {
        on = false;
      };
    }, []),
  );
  const view = screenState(glance, live, state.loaded.glance, state.failed.glance);
  const leagues = useMemo(() => glance?.leagues ?? [], [glance]);
  // An older server has no ranked list yet: the waiver and trade advice in the leagues read stands in, so the Desk is never a page of words.
  const shown = useMemo(() => movesToShow(moves, glance, state.missing.moves), [moves, glance, state.missing.moves]);
  const open = useMemo(() => shown.list.filter((m) => !m.done), [shown]);
  const headlineMoves = useMemo(() => moves ?? (open.length ? { state: 'moves', moves: open } : null), [moves, open]);
  const headline = useMemo(() => (view.loading ? null : deskHeadline({ glance, moves: headlineMoves, live, now, glanceLoaded: state.loaded.glance })), [view.loading, glance, headlineMoves, live, now, state.loaded.glance]);
  const games = useMemo(() => gameViews(live, glance, now), [live, glance, now]);
  const players = useMemo(() => playerViews(leagues, now), [leagues, now]);
  const rows = useMemo(() => (beginner ? [beginnerLeague(leagues)].filter(Boolean) : leagues).map((l) => leagueView(l!, now)), [beginner, leagues, now]);
  const panel = beginner ? null : movesPanel(headlineMoves);
  // Photo cards: one for a beginner, two when there is no players panel to sit beside the count.
  const cards = open.slice(0, beginner ? 1 : players.length ? 0 : 2);
  const avail = useMemo(() => deskAvailability(state), [state]);

  // The lights flash once for each new scoring play of yours that arrives while the Desk is open.
  const seen = useRef<Set<string> | null>(null);
  const [flash, setFlash] = useState<{ team: string | null; key: number }>({ team: null, key: 0 });
  useEffect(() => {
    if (!live) return;
    if (seen.current === null) {
      seen.current = new Set([...(live.events ?? []).map((e) => e.id), ...(live.withdrawn_ids ?? [])]);
      return;
    }
    // A withdrawn play must never flash, even if it comes back with the same id.
    for (const id of live.withdrawn_ids ?? []) seen.current.add(id);
    const fresh = newEventsFor(seen.current, live);
    for (const e of live.events ?? []) seen.current.add(e.id);
    const recent = fresh.filter((e) => e.noticed_at && Date.now() - Date.parse(e.noticed_at) < 3 * 60_000);
    if (live.state === 'live' && recent.length && !reduced) setFlash((f) => ({ team: recent[0].team ?? null, key: f.key + 1 }));
  }, [live, reduced]);

  const layout = deskPictureLayout(W, H);
  const headerBottom = insets.top + 56;
  const col = contentWidth(W);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  }, [refreshAll]);

  const openLeague = (id: string) => {
    const l = leagues.find((x) => x.league_id === id);
    if (!l) return;
    void setLastLeague({ leagueId: l.league_id, leagueName: l.league_name });
    navigation.navigate('Matchup', { leagueId: l.league_id, leagueName: l.league_name });
  };
  const today = useMemo(() => todayTarget(leagues, lastLeagueId), [leagues, lastLeagueId]);
  const openToday = () => {
    if (!today) return;
    void setLastLeague(today);
    navigation.navigate('Dashboard', today);
  };
  const openMove = (m: (typeof open)[number]) => {
    const dest = moveDestination(m);
    void setLastLeague({ leagueId: m.league_id, leagueName: m.league_name });
    navigation.navigate(dest.name, dest.params);
  };
  const openGame = (g: DeskGameView) => navigation.navigate('DeskGame', { game: g.game });
  const openStep = (key: FirstStep['key']) => {
    if (key === 'connect') navigation.navigate('Home', { openAddLeague: true });
    else if (key === 'sample') navigation.navigate('SampleLeague');
    else if (key === 'practice') navigation.navigate('GmGame');
    else navigation.navigate('FirstLeagueGuide');
  };

  // The camera push-in: while a window zooms open, this whole layer scales with it.
  const deskLayer = useAnimatedStyle(() => {
    const f = zoomFrame(zoomX.value, zoomRect.value, W, H);
    return { transform: [{ translateX: f.deskTx }, { translateY: f.deskTy }, { scale: f.deskScale }] };
  });

  const stale = state.snapshot.glanceAt;
  const noteText = offline
    ? `You are offline. Showing what we last loaded.${stale ? ` ${lastUpdatedText(stale, now)}.` : ''}`
    : state.failed.glance && glance
      ? `We could not refresh just now.${stale ? ` ${lastUpdatedText(stale, now)}.` : ''}`
      : null;

  const user = session?.user;
  const meta = (user?.user_metadata ?? {}) as { avatar_url?: string; picture?: string; full_name?: string };
  const accountName = meta.full_name || user?.email || 'Account';

  return (
    <Animated.View style={[styles.root, { backgroundColor: DESK_BOTTOM[isDark ? 'dark' : 'light'] }, deskLayer]} testID="desk-screen">
      <ScrollView
        contentContainerStyle={{ paddingBottom: footerClearance(insets.bottom, spacing.xl) }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
      >
        <View style={{ minHeight: H }}>
          <DeskBackdrop layout={layout} flashTeam={flash.team} flashKey={flash.key} />
          <View style={{ width: col, alignSelf: 'center', gap: spacing.md }}>
            <DeskHeader paddingTop={insets.top} avatarUri={meta.avatar_url ?? meta.picture ?? null} name={accountName} onAccount={() => navigation.navigate('More')} />
            <Hero headline={headline} loading={view.loading} minHeight={heroMinHeight(layout, headerBottom)} />
            {view.loading ? (
              <DeskSkeleton beginner={beginner} />
            ) : (
              <>
                {today ? <TodayButton leagueName={today.leagueName} onOpen={openToday} /> : null}
                {games.length ? <GameRail games={games} onOpen={openGame} /> : null}
                {!games.length && avail.games === 'error' && avail.gamesNote ? <DeskNote text={avail.gamesNote} /> : null}
                {noteText ? <DeskNote text={noteText} /> : null}
                {!glance && state.missing.glance ? <DeskNote text="Your Desk is coming soon. Your leagues are in the Leagues tab." action="Open Leagues" onAction={() => navigation.navigate('Home')} /> : null}
                {!glance && state.failed.glance ? <DeskNote text="Your leagues did not load." action="Try again" onAction={onRefresh} /> : null}
                {liveFeedNote(live) ? <DeskNote text={liveFeedNote(live) as string} /> : null}
                {view.upsell ? <DeskNote text={`${view.upsell.title}. ${view.upsell.body}`} action="See Pro" onAction={() => navigation.navigate('Paywall')} /> : null}
                {rows.length ? <LeaguesWindow rows={rows} onOpen={openLeague} /> : null}
                {cards.map((m) => (
                  <PhotoCard key={m.id} title={m.headline} sub={`${moveKindWord(m.kind)} in ${m.league_name}`} detail={m.reason} player={movePlayer(m, glance, live)} style={{ marginHorizontal: spacing.md }} onOpen={() => openMove(m)} accessibilityLabel={`${m.headline}. ${m.league_name}. ${m.reason ?? ''}`} accessibilityHint="Opens this move" testID={`desk-move-${m.id}`} />
                ))}
                {view.failedLeagues.length ? <DeskNote text={`${view.failedLeagues.join(', ')} did not load. Pull down to try again.`} /> : null}
                {view.noLeagues ? <StepsWindow steps={firstSteps(false)} onOpen={openStep} /> : null}
                {!beginner && !panel && avail.moves === 'error' && avail.movesNote && !view.noLeagues ? <DeskNote text={avail.movesNote} /> : null}
                {!players.length && avail.players === 'error' && avail.playersNote && !view.noLeagues ? <DeskNote text={avail.playersNote} /> : null}
                {((panel && !cards.length) || players.length) && !view.noLeagues ? (
                  <View style={deskStyles.pair}>
                    {panel && !cards.length ? <MovesPanel view={panel} onOpen={() => navigation.navigate('Moves')} style={{ flex: 1 }} /> : null}
                    {players.length ? <PlayersPanel players={players} onOpen={() => navigation.navigate('DeskPlayers')} style={{ flex: 1.25 }} /> : null}
                  </View>
                ) : null}
                {beginner && leagues.length ? <StepsWindow steps={firstSteps(true)} onOpen={openStep} /> : null}
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
