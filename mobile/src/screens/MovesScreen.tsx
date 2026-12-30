import React, { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PressableScale from '../components/PressableScale';
import PhotoCard, { type PhotoCardPlayer } from '../components/desk/PhotoCard';
import { DeskNote, DeskSkeleton, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { deskStore } from '../lib/deskData';
import { kickoffText, moveDestination, moveKindWord, movePlayer, movesToShow } from '../lib/deskView';
import type { DeskMove } from '../lib/deskTypes';
import { setLastLeague } from '../lib/lastLeague';
import { lastUpdatedText } from '../lib/offlineToday';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { useOffline } from '../lib/useOffline';
import { FS, fontWeights, spacing } from '../theme';

/**
 * MOVES (top-level tab, and the page the Desk's Moves window opens): the ranked list across every league, with a check-off.
 * Read-only advice: checking a move off only marks it done here; it never changes a league. Each row opens the league's own page
 * for that move (Matchup, Waivers or Trade Hub). The server decides what a Free account sees (lib/deskView, modules/desk_moves).
 */
export default function MovesScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { colors } = usePanel();
  const state = useDeskState();
  const refresh = useDeskRefresh(['moves'], { poll: false });
  const offline = useOffline();
  const [refreshing, setRefreshing] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const moves = state.snapshot.moves;
  const now = Date.now();

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  const open = (m: DeskMove) => {
    const dest = moveDestination(m);
    void setLastLeague({ leagueId: m.league_id, leagueName: m.league_name });
    navigation.navigate(dest.name, dest.params);
  };
  const toggle = async (m: DeskMove) => {
    setSaveFailed(false);
    const ok = await deskStore.setMoveDone(m.id, !m.done);
    if (!ok) setSaveFailed(true);
  };

  const { list, ranked } = movesToShow(moves, state.snapshot.glance, state.missing.moves);
  const who = (m: DeskMove) => movePlayer(m, state.snapshot.glance, state.snapshot.live);
  const todo = list.filter((m) => !m.done);
  const done = list.filter((m) => m.done);
  const loading = !moves && !state.loaded.moves && !state.failed.moves;
  const stale = state.snapshot.movesAt;
  const message =
    !ranked
      ? list.length
        ? null
        : 'No moves to show right now. Pull down to check again.'
      : !moves && state.failed.moves
        ? 'Your moves did not load. Pull down to try again.'
        : moves?.state === 'moves'
          ? null
          : moves?.message || (moves ? 'Nothing needs you right now.' : null);
  // The server could not read which moves were checked off: every move can look open, so checking is paused until a good read.
  const doneUnknown = moves?.done_available === false;
  const missing = (moves?.missing_leagues ?? []).map((m) => m.league_name).filter(Boolean);

  // One flat list: the open moves, then (when there are any) a "Checked off" heading and the done ones.
  const rows: MoveListRow[] = [...todo.map((m): MoveListRow => ({ kind: 'move', key: m.id, move: m })), ...(done.length ? [{ kind: 'section' as const, key: 'section-done' }, ...done.map((m): MoveListRow => ({ kind: 'move', key: m.id, move: m }))] : [])];

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.key}
      contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.lg }}
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
      initialNumToRender={10}
      windowSize={7}
      testID="moves-screen"
      ListHeaderComponentStyle={styles.header}
      ListHeaderComponent={
        <View style={styles.headerGap}>
          <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            {todo.length && !doneUnknown ? `${todo.length} ${todo.length === 1 ? 'move' : 'moves'} to make` : 'Moves'}
          </AppText>
          {offline && stale ? <DeskNote text={`You are offline. Showing what we last loaded. ${lastUpdatedText(stale, now)}.`} /> : null}
          {saveFailed ? <DeskNote text="That did not save. Try again." /> : null}
          {doneUnknown ? <DeskNote text="Your checked-off moves could not be loaded, so some may show as open. Pull down to try again." /> : null}
          {loading ? <DeskSkeleton beginner /> : null}
          {message ? <DeskNote text={message} /> : null}
        </View>
      }
      renderItem={({ item: row }) =>
        row.kind === 'section' ? (
          <AppText style={[styles.section, { color: colors.textSecondary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            Checked off
          </AppText>
        ) : (
          <MoveRow move={row.move} player={who(row.move)} now={now} onOpen={() => open(row.move)} onToggle={ranked && !doneUnknown ? () => toggle(row.move) : undefined} />
        )
      }
      ListFooterComponentStyle={styles.footer}
      ListFooterComponent={
        <View style={styles.headerGap}>
          {missing.length ? <DeskNote text={`${missing.join(', ')} could not be read, so its moves are not here yet.`} /> : null}
          {moves?.locked_kinds?.length && moves.state !== 'unavailable' ? <DeskNote text="Waiver and trade moves are part of Pro." action="See Pro" onAction={() => navigation.navigate('Paywall')} /> : null}
          {ranked && list.length ? <AppText style={[styles.fine, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            Checking a move off only marks it here. It never changes your league.
          </AppText> : null}
        </View>
      }
    />
  );
}

type MoveListRow = { kind: 'move'; key: string; move: DeskMove } | { kind: 'section'; key: string };

const RowGap = () => <View style={{ height: spacing.md }} />;

function MoveRow({ move, player, onOpen, onToggle, now: t }: { move: DeskMove; player: PhotoCardPlayer | null; onOpen: () => void; onToggle?: () => void; now: number }) {
  const { colors } = usePanel();
  const by = move.deadline?.at ? kickoffText(move.deadline.at, t) : null;
  return (
    <PhotoCard
      title={move.headline}
      sub={[`${moveKindWord(move.kind)} in ${move.league_name}`, by ? `by ${by}` : ''].filter(Boolean).join(', ')}
      detail={move.reason}
      player={player}
      done={Boolean(move.done)}
      onOpen={onOpen}
      accessibilityLabel={`${move.action ?? 'Open'}: ${move.headline}. ${move.league_name}. ${move.reason ?? ''}`}
      testID={`move-open-${move.id}`}
      leading={
        onToggle ? (
          <PressableScale onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(move.done) }} accessibilityLabel={`${move.headline}, ${move.league_name}`} accessibilityHint={move.done ? 'Double tap to mark not done' : 'Double tap to check off'} style={styles.check} testID={`move-check-${move.id}`}>
            <Ionicons name={move.done ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={move.done ? (colors.successText) : colors.textSecondary} />
          </PressableScale>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
  section: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, paddingHorizontal: spacing.xs },
  fine: { fontSize: FS.bodySm, lineHeight: 20, paddingHorizontal: spacing.xs },
  header: { marginBottom: spacing.md },
  headerGap: { gap: spacing.md },
  footer: { marginTop: spacing.md },
  check: { width: 52, minHeight: 64, alignItems: 'center', justifyContent: 'center' },
});
