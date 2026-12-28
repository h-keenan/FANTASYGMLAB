import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PressableScale from '../components/PressableScale';
import { usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { getLastLeague } from '../lib/lastLeague';
import { useDeskState } from '../lib/useDesk';
import { FS, fontWeights, spacing } from '../theme';

type Row = { key: string; icon: React.ComponentProps<typeof Ionicons>['name']; title: string; detail: string; go: () => void };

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

  const openGames = async () => {
    const last = await getLastLeague().catch(() => null);
    const target = last ?? (firstLeague ? { leagueId: firstLeague.league_id, leagueName: firstLeague.league_name } : null);
    if (target) navigation.navigate('Games', target);
    else navigation.navigate('Home', { openAddLeague: true });
  };

  const rows: Row[] = [
    { key: 'sim', icon: 'football-outline', title: 'Fantasy Sim and practice season', detail: 'Draft a team and play a full season as GM', go: () => navigation.navigate('GmGame') },
    { key: 'quick', icon: 'flash-outline', title: 'Quick game', detail: 'Jump straight into a short game', go: () => navigation.navigate('GmGame', { quickStart: true }) },
    { key: 'lobby', icon: 'globe-outline', title: 'Public sim leagues', detail: 'Join a league that is open to everyone', go: () => navigation.navigate('SimLobby') },
    { key: 'friends', icon: 'people-outline', title: 'Start a sim league with friends', detail: 'Make a league and share its code', go: () => navigation.navigate('SimLobbyCreate') },
    { key: 'games', icon: 'trophy-outline', title: 'Games', detail: firstLeague ? "What-if simulator and weekly pick'em for your league" : 'Connect a league to use the what-if simulator and pick\'em', go: () => void openGames() },
  ];
  return (
    <ScrollView contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.md, gap: spacing.md }} testID="play-screen">
      <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        Play
      </AppText>
      <View style={[panel, { overflow: 'hidden' }]}>
        {rows.map((r, i) => (
          <PressableScale key={r.key} onPress={r.go} accessibilityRole="button" accessibilityLabel={`${r.title}. ${r.detail}`} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider }]} testID={`play-${r.key}`}>
            <Ionicons name={r.icon} size={24} color={colors.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText style={[styles.rowTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
                {r.title}
              </AppText>
              <AppText style={[styles.rowSub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
                {r.detail}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </PressableScale>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.headline, lineHeight: 30, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rowTitle: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.semibold },
  rowSub: { fontSize: FS.bodySm, lineHeight: 20 },
});
