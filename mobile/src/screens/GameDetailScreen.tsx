import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import GlassCard from '../components/GlassCard';
import GameKeyPlayers from '../components/desk/GameKeyPlayers';
import PhotoCard from '../components/desk/PhotoCard';
import TeamHelmet from '../components/TeamHelmet';
import { DeskNote, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { gameViews, keyPlayersGameId, playerViews, sameGame } from '../lib/deskView';
import type { DeskGame } from '../lib/deskTypes';
import { NFL_TEAMS, teamNickname } from '../lib/onboardingFlow';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { stubPlayer } from '../lib/playerQuickView';
import { setLastLeague } from '../lib/lastLeague';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { api } from '../lib/api';
import { errorStatus, keyPlayersPlan, keyPlayersPollMs, startersBesideKey, startersLeagues } from '../lib/gameKeyPlayers';
import { queryKeys } from '../lib/queryKeys';
import { usePullRefresh } from '../lib/usePullRefresh';
import { FS, fontWeights, spacing } from '../theme';

const nickname = (code: string) => {
  const team = NFL_TEAMS.find((t) => t.code === code);
  return team ? teamNickname(team) : code;
};

/**
 * A GAME, opened from Today's NFL scores strip: one compact score card, which of your players are in it, then the key players of both teams
 * (best performers as the game goes, names to watch before kickoff). Simple on purpose.
 */
export default function GameDetailScreen() {
  const navigation = useNavigation<any>();
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const route = useRoute<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { colors, live } = usePanel();
  const state = useDeskState();
  const refresh = useDeskRefresh(['live', 'glance'], { poll: true });
  const params = route.params?.game as DeskGame;
  const isFocused = useIsFocused();
  const now = Date.now();
  // The freshest copy of this game (the Desk keeps polling while it is open), found by its teams because the strip's own ids are not the Desk's; else the one that was tapped, with its own state and score.
  const tapped = useMemo(() => gameViews({ games: [params] }, null, now)[0], [params, now]);
  const g = useMemo(() => gameViews(state.snapshot.live, state.snapshot.glance, now).find((x) => sameGame(x, params)) ?? tapped, [state.snapshot, params, tapped, now]);
  // Only a real server id can be read; a made-up one (or an unknown season or week) sends nothing and the section stays hidden.
  const keyId = keyPlayersGameId(g.id) ?? keyPlayersGameId(tapped.id);
  const starters = g.game.your_starters ?? [];
  const points = useMemo(() => new Map(playerViews(state.snapshot.glance?.leagues ?? [], now).map((p) => [p.id, p])), [state.snapshot.glance, now]);
  const yoursIds = useMemo(() => new Set(starters.map((x) => x.player_id)), [starters]);
  const yourLeagues = useMemo(() => startersLeagues(starters), [starters]);
  // The whole game's best performers: a light read of its own (not part of what Today polls). An older server answers 404 and the section stays hidden.
  const keyQuery = useQuery({
    queryKey: queryKeys.gameKeyPlayers(keyId ?? 'none'),
    queryFn: () => api.getGameKeyPlayers(keyId as string),
    enabled: keyId != null,
    retry: (count, err) => errorStatus(err) !== 404 && count < 1,
    staleTime: 10_000,
    refetchInterval: (query) => (isFocused && AppState.currentState === 'active' ? keyPlayersPollMs(query.state.data) : false),
    refetchIntervalInBackground: false,
  });
  const keyPlan = keyPlayersPlan({ data: keyQuery.data, pending: keyId != null && keyQuery.isPending, error: keyQuery.error, yoursIds, yourLeagues });
  // A player of yours who is also a key player shows once, in Key players, marked "Yours"; the Your players part lists only the rest.
  const others = startersBesideKey(starters, keyPlan);
  const allInKey = starters.length > 0 && others.length === 0;
  const refetchQuery = keyQuery.refetch;
  const refetchKey = useCallback(async () => (keyId != null ? refetchQuery() : undefined), [keyId, refetchQuery]);
  // The game moved on (kickoff, halftime, final) according to the Desk's own poll: ask for the list again now, not at the next tick.
  const gameState = g.game.state ?? '';
  const seenState = useRef(gameState);
  useEffect(() => {
    if (seenState.current === gameState) return;
    seenState.current = gameState;
    void refetchKey();
  }, [gameState, refetchKey]);
  const retryKey = useCallback(() => void refetchKey(), [refetchKey]);
  const pull = usePullRefresh(() => Promise.all([refresh(), refetchKey()]));
  return (
    <View style={{ flex: 1 }} testID="game-detail-screen">
      <ScrollView refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} />} contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg, gap: spacing.lg }}>
        <GlassCard padding="md" testID="game-score-card">
          <View style={styles.teams} accessible accessibilityRole="header" accessibilityLabel={`${nickname(g.away)} at ${nickname(g.home)}. ${g.label}`}>
            <TeamSide code={g.away} name={nickname(g.away)} />
            <View style={styles.middle}>
              {g.awayScore != null && g.homeScore != null ? (
                <AppText style={[styles.score, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
                  {`${g.awayScore} - ${g.homeScore}`}
                </AppText>
              ) : (
                <AppText style={[styles.at, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
                  at
                </AppText>
              )}
              <AppText style={[styles.status, { color: g.live ? live : colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
                {g.status}
              </AppText>
            </View>
            <TeamSide code={g.home} name={nickname(g.home)} />
          </View>
        </GlassCard>
        {g.game.your_starters === undefined || allInKey ? null : (
          <AppText style={[styles.section, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            Your players
          </AppText>
        )}
        {allInKey || (starters.length === 0 && g.game.your_starters === undefined) ? null : others.length ? (
          <View style={{ gap: spacing.sm }}>
            {others.map((s) => {
              const lg = s.leagues?.[0];
              const row = points.get(s.player_id);
              return (
                <PhotoCard
                  key={s.player_id}
                  title={shortPlayerName(s.name)}
                  sub={[s.position, s.team].filter(Boolean).join(', ')}
                  detail={lg?.league_name}
                  trailing={row?.points}
                  player={{ id: s.player_id, name: s.name, team: s.team, position: s.position }}
                  accessibilityLabel={`${s.name}${row?.points ? `, ${row.points} points` : ''}`}
                  accessibilityHint="Opens the player page"
                  onOpen={() => {
                    // No league on record for this player: the quick view still opens (without league value context).
                    if (!lg) {
                      openQuickView(stubPlayer({ player_id: s.player_id, name: s.name, position: s.position, team: s.team }));
                      return;
                    }
                    void setLastLeague({ leagueId: lg.league_id, leagueName: lg.league_name });
                    navigation.navigate('PlayerDetail', { player: stubPlayer({ player_id: s.player_id, name: s.name, position: s.position, team: s.team }), leagueId: lg.league_id, leagueName: lg.league_name });
                  }}
                />
              );
            })}
          </View>
        ) : (
          <DeskNote text="None of your starters are in this game." />
        )}
        <GameKeyPlayers plan={keyPlan} onRetry={retryKey} />
      </ScrollView>
    </View>
  );
}

function TeamSide({ code, name }: { code: string; name: string }) {
  const { colors } = usePanel();
  return (
    <View style={styles.side}>
      <TeamHelmet team={code} size={48} />
      <AppText style={[styles.sub, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
        {name}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: FS.bodySm, lineHeight: 18, fontWeight: fontWeights.semibold, textAlign: 'center' },
  teams: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  side: { flex: 1, alignItems: 'center', gap: spacing.xs },
  middle: { alignItems: 'center', gap: 2, flexShrink: 0, maxWidth: '40%' },
  score: { fontSize: FS.headline, lineHeight: 34, fontWeight: fontWeights.bold },
  at: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold },
  sub: { fontSize: FS.bodySm, textAlign: 'center', fontWeight: fontWeights.semibold },
  section: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold },
});
