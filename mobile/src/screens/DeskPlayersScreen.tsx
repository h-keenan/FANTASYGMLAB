import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import ZoomWindow from '../components/desk/ZoomWindow';
import { DeskNote, PlayerRow, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { playerViews } from '../lib/deskView';
import { stubPlayer } from '../lib/playerQuickView';
import { setLastLeague } from '../lib/lastLeague';
import { useDeskState } from '../lib/useDesk';
import { FS, fontWeights, spacing } from '../theme';

/**
 * YOUR PLAYERS, opened from the Desk's panel: every one of your players who is live or playing today, with his points where a
 * game has started. Each row opens the existing player page. (There is no older page that lists players across leagues.)
 */
export default function DeskPlayersScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { panel, colors, divider } = usePanel();
  const state = useDeskState();
  const leagues = state.snapshot.glance?.leagues ?? [];
  const players = useMemo(() => playerViews(leagues, Date.now()), [leagues]);
  return (
    <ScrollView contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.md, gap: spacing.md }} testID="desk-players-screen">
      <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        Your players
      </AppText>
      {players.length ? (
        <View style={[panel, { overflow: 'hidden', paddingHorizontal: spacing.lg }]}>
          {players.map((p, i) => (
            <ZoomWindow
              key={p.id}
              accessibilityLabel={`${p.name}${p.points ? `, ${p.points} points` : ''}, ${p.leagueName}`}
              accessibilityHint="Opens the player page"
              style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider } : undefined}
              onOpen={() => {
                void setLastLeague({ leagueId: p.leagueId, leagueName: p.leagueName });
                navigation.navigate('PlayerDetail', { player: stubPlayer({ player_id: p.id, name: p.name, position: p.position, team: p.team }), leagueId: p.leagueId, leagueName: p.leagueName });
              }}
            >
              <PlayerRow p={p} showLeague />
            </ZoomWindow>
          ))}
        </View>
      ) : (
        <DeskNote text="None of your players are live or playing today." />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.headline, lineHeight: 30, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
});
