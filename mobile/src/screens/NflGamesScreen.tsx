import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import EmptyState from '../components/EmptyState';
import PageStatusLine from '../components/PageStatusLine';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import TeamHelmet from '../components/TeamHelmet';
import Tag from '../components/Tag';
import { ListRow, Surface } from '../components/kit';
import { LargeTitle, SectionTitle } from '../components/TitleKit';
import { DeskSkeleton, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { gameViews, type DeskGameView } from '../lib/deskView';
import { emptyGamesCopy, gameSections, nflTeamName } from '../lib/nflGames';
import { listRowDivider } from '../lib/uiPrimitives';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { spacing } from '../theme';

/**
 * NFL GAMES (a page of the menu, twin of the website's /nfl-games): this week's games in three groups, live first, then coming up, then
 * finished. Same read as Today's score strip (the Desk's live feed); every game opens the same game page the strip opens (GameDetail).
 * Teams wear our own helmets, never an NFL logo.
 */
export default function NflGamesScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { colors } = usePanel();
  const state = useDeskState();
  const refresh = useDeskRefresh(['live'], { poll: true });
  const [refreshing, setRefreshing] = useState(false);
  const live = state.snapshot.live;
  const now = Date.now();
  const games = useMemo(() => (live?.games?.length ? gameViews(live, null, now) : []), [live, now]);
  const sections = gameSections(games);
  const loading = !live && !state.loaded.live && !state.failed.live;
  const empty = emptyGamesCopy(live?.message);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  return (
    <FlatList
      data={sections}
      keyExtractor={(section) => section.key}
      contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg }}
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
      testID="nfl-games-screen"
      ListHeaderComponentStyle={styles.header}
      ListHeaderComponent={
        <View style={styles.headerGap}>
          <View style={styles.titleRow} testID="nfl-games-title-row">
            <LargeTitle>NFL games</LargeTitle>
            <PageStatusLine context={live?.week ? `Week ${live.week}` : undefined} onRefresh={() => void onRefresh()} refreshing={refreshing} refreshLabel="Refresh games" />
          </View>
          {state.failed.live && live ? <RefreshFailedStrip onRetry={() => void onRefresh()} /> : null}
          {loading ? <DeskSkeleton beginner /> : null}
          {!loading && state.failed.live && !live ? <EmptyState title="Could not load the games" subtitle="Pull down to try again." topic="games" /> : null}
          {!loading && !(state.failed.live && !live) && sections.length === 0 ? <EmptyState title={empty.title} subtitle={empty.subtitle} topic="games" /> : null}
        </View>
      }
      renderItem={({ item: section }) => (
        <View style={styles.section} testID={`nfl-games-${section.key}`}>
          <SectionTitle>{section.title}</SectionTitle>
          <Surface padding="none">
            {section.games.map((g, i) => (
              <NflGameRow key={g.id} game={g} divider={listRowDivider(i, section.games.length)} onOpen={() => navigation.navigate('GameDetail', { game: g.game })} />
            ))}
          </Surface>
        </View>
      )}
    />
  );
}

const RowGap = () => <View style={{ height: spacing.md }} />;

function NflGameRow({ game, divider, onOpen }: { game: DeskGameView; divider: boolean; onOpen: () => void }) {
  const score = game.awayScore != null && game.homeScore != null ? `${game.awayScore}-${game.homeScore}` : undefined;
  return (
    <ListRow
      avatar={<TeamHelmet team={game.home} size={28} />}
      title={`${nflTeamName(game.away)} at ${nflTeamName(game.home)}`}
      subtitle={game.status}
      value={score}
      trailing={!score && game.yourPlayers > 0 ? <Tag label={game.yourPlayers === 1 ? '1 of yours' : `${game.yourPlayers} of yours`} tone="accent" /> : undefined}
      onPress={onOpen}
      divider={divider}
      accessibilityLabel={`${game.label}. ${game.status}${game.yourPlayers > 0 ? `. ${game.yourPlayers === 1 ? '1 of yours' : `${game.yourPlayers} of yours`}` : ''}`}
      testID="nfl-game-row"
    />
  );
}

const styles = StyleSheet.create({
  header: { marginBottom: spacing.md },
  headerGap: { gap: spacing.md },
  titleRow: { gap: spacing.xs },
  section: { gap: spacing.sm },
});
