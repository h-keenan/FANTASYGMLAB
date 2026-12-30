import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PhotoCard from '../components/desk/PhotoCard';
import TeamHelmet from '../components/TeamHelmet';
import { DeskNote, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { gameViews, playerViews } from '../lib/deskView';
import type { DeskGame } from '../lib/deskTypes';
import { NFL_TEAMS, teamNickname } from '../lib/onboardingFlow';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { stubPlayer } from '../lib/playerQuickView';
import { setLastLeague } from '../lib/lastLeague';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { FS, fontWeights, spacing } from '../theme';

const nickname = (code: string) => {
  const team = NFL_TEAMS.find((t) => t.code === code);
  return team ? teamNickname(team) : code;
};

/**
 * A GAME, opened from Today's NFL scores strip: the score, the clock and which of your players are in it. Simple on purpose.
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
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);
  const params = route.params?.game as DeskGame;
  const now = Date.now();
  // The freshest copy of this game (the Desk keeps polling while it is open), else the one that was tapped.
  const g = useMemo(() => gameViews(state.snapshot.live, state.snapshot.glance, now).find((x) => x.id === params.game_id) ?? gameViews({ games: [params] }, null, now)[0], [state.snapshot, params, now]);
  const starters = g.game.your_starters ?? [];
  const points = useMemo(() => new Map(playerViews(state.snapshot.glance?.leagues ?? [], now).map((p) => [p.id, p])), [state.snapshot.glance, now]);
  const title = `${nickname(g.away)} at ${nickname(g.home)}`;
  return (
    <View style={{ flex: 1 }} testID="game-detail-screen">
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />} contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg, gap: spacing.lg }}>
        <View>
          <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            {title}
          </AppText>
          <AppText style={[styles.status, { color: g.live ? live : colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            {g.status}
          </AppText>
        </View>
        <View style={styles.teams} accessible accessibilityLabel={g.label}>
          <TeamSide code={g.away} score={g.awayScore} name={nickname(g.away)} />
          <TeamSide code={g.home} score={g.homeScore} name={nickname(g.home)} />
        </View>
        {g.game.your_starters === undefined ? null : (
          <AppText style={[styles.section, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            Your players
          </AppText>
        )}
        {starters.length === 0 && g.game.your_starters === undefined ? null : starters.length ? (
          <View style={{ gap: spacing.sm }}>
            {starters.map((s) => {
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
      </ScrollView>
    </View>
  );
}

function TeamSide({ code, score, name }: { code: string; score: string | null; name: string }) {
  const { colors } = usePanel();
  return (
    <View style={styles.side}>
      <TeamHelmet team={code} size={64} />
      {score != null ? (
        <AppText style={[styles.score, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
          {score}
        </AppText>
      ) : null}
      <AppText style={[styles.sub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
        {name}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold },
  status: { fontSize: FS.bodyLg, lineHeight: 24, fontWeight: fontWeights.semibold },
  teams: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md },
  side: { alignItems: 'center', gap: spacing.sm, minWidth: 96 },
  score: { fontSize: FS.hero, lineHeight: 52, fontWeight: fontWeights.bold },
  sub: { fontSize: FS.bodyLg },
  section: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold },
});
