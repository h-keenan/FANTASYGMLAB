import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PressableScale from '../components/PressableScale';
import PhotoCard from '../components/desk/PhotoCard';
import { usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { getLastLeague } from '../lib/lastLeague';
import { firstLeagueFor } from '../lib/leaguePlatform';
import { useDeskState } from '../lib/useDesk';
import { FS, fontWeights, spacing } from '../theme';
import Icon from '../components/Icon';
import { useNoLeaguePrompt } from '../lib/noLeaguePrompt';

/** The faces on the two big cards, from the founders' approved picture. Decoration only: neither is a hint or advice. */
const SIM_FACE = { id: '4984', name: 'Josh Allen', team: 'BUF', position: 'QB' };
const GUESS_FACE = { id: '9509', name: 'Bijan Robinson', team: 'ATL', position: 'RB' };

type Row = { key: string; icon: React.ComponentProps<typeof Ionicons>['name']; title: string; detail: string; go: () => void; color: string };

/**
 * PLAY (top-level tab): everything that is a game and not your real leagues. Fantasy Sim and the practice season (the same game:
 * draft a team and play a full season as GM), a quick game, public and friend sim leagues, and Games (the what-if simulator and
 * weekly pick'em), which belongs to a league, so it opens for the league you used last.
 */
export default function PlayScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { panel, colors, divider } = usePanel();
  const state = useDeskState();
  const firstLeague = state.snapshot.glance?.leagues?.[0];

  const promptNoLeague = useNoLeaguePrompt();
  const withLeague = async (route: 'Games' | 'GuessThePlayerLeaderboard') => {
    const last = await getLastLeague().catch(() => null);
    const saved = (state.snapshot.glance?.leagues ?? []).map((league) => ({ leagueId: league.league_id, leagueName: league.league_name }));
    // The league last used, else the first saved one, skipping imported leagues the screen cannot open for.
    const target = firstLeagueFor(route, [last, ...saved]);
    if (target) navigation.navigate(route, target);
    else promptNoLeague(route === 'Games' ? 'Games' : 'The leaderboard', saved.length > 0 || Boolean(last));
  };

  const rows: Row[] = [
    { key: 'quick', icon: 'flash', color: colors.premium, title: 'Quick game', detail: 'Jump straight into a short game', go: () => navigation.navigate('GmGame', { quickStart: true }) },
    { key: 'lobby', icon: 'globe', color: colors.accent, title: 'Join a sim league', detail: "With a friend's code, or one open to everyone", go: () => navigation.navigate('SimLobby') },
    { key: 'friends', icon: 'people', color: colors.violet, title: 'Start a sim league with friends', detail: 'Make a league and share its code', go: () => navigation.navigate('SimLobbyCreate') },
    { key: 'games', icon: 'trophy', color: colors.success, title: 'Games', detail: firstLeague ? "What-if simulator and weekly pick'em for your league" : 'Connect a league to use the what-if simulator and pick\'em', go: () => void withLeague('Games') },
  ];
  return (
    <ScrollView contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg, gap: spacing.md }} testID="play-screen">
      <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        Play
      </AppText>
      <PhotoCard tall title="Fantasy Sim" detail="Draft a team and run it for a full season" player={SIM_FACE} onOpen={() => navigation.navigate('GmGame')} accessibilityLabel="Fantasy Sim. Draft a team and run it for a full season" testID="play-sim" />
      <PhotoCard tall title="Guess the player" detail="One mystery player a day. See how your league is doing" player={GUESS_FACE} onOpen={() => void withLeague('GuessThePlayerLeaderboard')} accessibilityLabel="Guess the player. One mystery player a day. See how your league is doing" testID="play-guess" />
      <View style={[panel, { overflow: 'hidden' }]}>
        {rows.map((r, i) => (
          <PressableScale key={r.key} onPress={r.go} accessibilityRole="button" accessibilityLabel={`${r.title}. ${r.detail}`} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider }]} testID={`play-${r.key}`}>
            <Ionicons name={r.icon} size={24} color={r.color} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText style={[styles.rowTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
                {r.title}
              </AppText>
              <AppText style={[styles.rowSub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
                {r.detail}
              </AppText>
            </View>
            <Icon name="chevron-right" size="md" color={colors.textSecondary} />
          </PressableScale>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rowTitle: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.semibold },
  rowSub: { fontSize: FS.bodySm, lineHeight: 20 },
});
