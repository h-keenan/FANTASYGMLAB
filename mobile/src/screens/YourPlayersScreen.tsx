import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PhotoCard from '../components/desk/PhotoCard';
import { DeskNote, DeskSkeleton, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { playerViews } from '../lib/deskView';
import { stubPlayer } from '../lib/playerQuickView';
import { setLastLeague } from '../lib/lastLeague';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { FS, fontWeights, spacing } from '../theme';

/**
 * YOUR PLAYERS (menu, General): every one of your players across leagues who is live or playing today, with his points where a
 * game has started. Each row opens the existing player page. (There is no other page that lists players across leagues.)
 */
export default function YourPlayersScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { colors } = usePanel();
  const state = useDeskState();
  const refresh = useDeskRefresh(['glance'], { poll: true });
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);
  const glance = state.snapshot.glance;
  // Same three states as Moves: loading, failed, and only then "nothing today".
  const loading = !glance && !state.loaded.glance && !state.failed.glance;
  const failed = !glance && state.failed.glance;
  const players = useMemo(() => playerViews(glance?.leagues ?? [], Date.now()), [glance]);
  return (
    <FlatList
      data={players}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg }}
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
      ListHeaderComponent={
        <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
          Your players
        </AppText>
      }
      ListHeaderComponentStyle={styles.header}
      ListEmptyComponent={
        loading ? (
          <DeskSkeleton beginner />
        ) : failed ? (
          <DeskNote text="Your players did not load. Pull down to try again." />
        ) : (
          <DeskNote text="None of your players are live or playing today." />
        )
      }
      initialNumToRender={10}
      windowSize={7}
      testID="your-players-screen"
      renderItem={({ item: p }) => (
        <PhotoCard
          title={p.name}
          sub={[p.position, p.team].filter(Boolean).join(', ')}
          detail={p.leagueName}
          trailing={p.points ?? p.when}
          trailingMuted={!p.points}
          player={p}
          accessibilityLabel={`${p.name}${p.points ? `, ${p.points} points` : p.when ? `, plays ${p.when}` : ''}, ${p.leagueName}`}
          accessibilityHint="Opens the player page"
          onOpen={() => {
            void setLastLeague({ leagueId: p.leagueId, leagueName: p.leagueName });
            navigation.navigate('PlayerDetail', { player: stubPlayer({ player_id: p.id, name: p.name, position: p.position, team: p.team }), leagueId: p.leagueId, leagueName: p.leagueName });
          }}
        />
      )}
    />
  );
}

const RowGap = () => <View style={{ height: spacing.sm }} />;

const styles = StyleSheet.create({
  header: { marginBottom: spacing.md },
  title: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
});
