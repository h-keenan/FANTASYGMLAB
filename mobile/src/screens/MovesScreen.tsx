import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from '../components/AppText';
import PressableScale from '../components/PressableScale';
import { DeskNote, DeskSkeleton, usePanel } from '../components/desk/DeskParts';
import { footerClearance } from '../lib/appFooter';
import { deskStore } from '../lib/deskData';
import { kickoffText, moveDestination } from '../lib/deskView';
import type { DeskMove } from '../lib/deskTypes';
import { setLastLeague } from '../lib/lastLeague';
import { lastUpdatedText } from '../lib/offlineToday';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { useOffline } from '../lib/useOffline';
import { FS, fontWeights, spacing } from '../theme';

const KIND_ICON: Record<string, React.ComponentProps<typeof Ionicons>['name']> = { lineup: 'clipboard-outline', waiver: 'add-circle-outline', trade: 'swap-horizontal-outline' };

/**
 * MOVES (top-level tab, and the page the Desk's Moves window opens): the ranked list across every league, with a check-off.
 * Read-only advice: checking a move off only marks it done here; it never changes a league. Each row opens the league's own page
 * for that move (Matchup, Waivers or Trade Hub). The server decides what a Free account sees (lib/deskView, modules/desk_moves).
 */
export default function MovesScreen() {
  const navigation = useNavigation<any>();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { panel, colors, divider, isDark } = usePanel();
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

  const list = moves?.moves ?? [];
  const todo = list.filter((m) => !m.done);
  const done = list.filter((m) => m.done);
  const loading = !moves && !state.loaded.moves && !state.failed.moves;
  const stale = state.snapshot.movesAt;
  const message =
    state.missing.moves
      ? 'Moves are not available yet on this version of the service. Your Desk and leagues still work.'
      : !moves && state.failed.moves
        ? 'Your moves did not load. Pull down to try again.'
        : moves?.state === 'moves'
          ? null
          : moves?.message || (moves ? 'Nothing needs you right now.' : null);
  const missing = (moves?.missing_leagues ?? []).map((m) => m.league_name).filter(Boolean);

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: headerHeight + spacing.md, paddingBottom: footerClearance(insets.bottom, spacing.xl), paddingHorizontal: spacing.md, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
      testID="moves-screen"
    >
      <AppText style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        {todo.length ? `${todo.length} ${todo.length === 1 ? 'move' : 'moves'} to make` : 'Moves'}
      </AppText>
      {offline && stale ? <DeskNote text={`You are offline. Showing what we last loaded. ${lastUpdatedText(stale, now)}.`} /> : null}
      {saveFailed ? <DeskNote text="That did not save. Try again." /> : null}
      {loading ? <DeskSkeleton beginner /> : null}
      {message ? <DeskNote text={message} /> : null}
      {todo.length ? (
        <View style={[panel, { overflow: 'hidden' }]}>
          {todo.map((m, i) => (
            <MoveRow key={m.id} move={m} first={i === 0} now={now} onOpen={() => open(m)} onToggle={() => toggle(m)} />
          ))}
        </View>
      ) : null}
      {done.length ? (
        <>
          <AppText style={[styles.section, { color: colors.textSecondary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            Checked off
          </AppText>
          <View style={[panel, { overflow: 'hidden' }]}>
            {done.map((m, i) => (
              <MoveRow key={m.id} move={m} first={i === 0} now={now} onOpen={() => open(m)} onToggle={() => toggle(m)} />
            ))}
          </View>
        </>
      ) : null}
      {missing.length ? <DeskNote text={`${missing.join(', ')} could not be read, so its moves are not here yet.`} /> : null}
      {moves?.locked_kinds?.length && moves.state !== 'unavailable' ? <DeskNote text="Waiver and trade moves are part of Pro." action="See Pro" onAction={() => navigation.navigate('Paywall')} /> : null}
      <AppText style={[styles.fine, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
        Checking a move off only marks it here. It never changes your league.
      </AppText>
    </ScrollView>
  );
}
function MoveRow({ move, first, onOpen, onToggle, now: t }: { move: DeskMove; first: boolean; onOpen: () => void; onToggle: () => void; now: number }) {
  const { colors, divider, isDark } = usePanel();
  const by = move.deadline?.at ? kickoffText(move.deadline.at, t) : null;
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider }]}>
      <PressableScale onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(move.done) }} accessibilityLabel={`${move.headline}, ${move.league_name}`} accessibilityHint={move.done ? 'Double tap to mark not done' : 'Double tap to check off'} style={styles.check} testID={`move-check-${move.id}`}>
        <Ionicons name={move.done ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={move.done ? (isDark ? colors.successBright : colors.success) : colors.textSecondary} />
      </PressableScale>
      <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${move.action ?? 'Open'}: ${move.headline}. ${move.league_name}`} style={styles.body} testID={`move-open-${move.id}`}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText style={[styles.headline, { color: colors.textPrimary }, move.done && { textDecorationLine: 'line-through', color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            {move.headline}
          </AppText>
          <AppText style={[styles.sub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            {[move.league_name, by ? `by ${by}` : ''].filter(Boolean).join(', ')}
          </AppText>
          {move.reason ? (
            <AppText style={[styles.sub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
              {move.reason}
            </AppText>
          ) : null}
        </View>
        <Ionicons name={KIND_ICON[move.kind] ?? 'chevron-forward'} size={18} color={colors.textSecondary} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: FS.headline, lineHeight: 30, fontWeight: fontWeights.bold, paddingHorizontal: spacing.xs },
  section: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, paddingHorizontal: spacing.xs },
  fine: { fontSize: FS.bodySm, lineHeight: 20, paddingHorizontal: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64 },
  check: { width: 52, minHeight: 64, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingRight: spacing.lg, minHeight: 64 },
  headline: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.semibold },
  sub: { fontSize: FS.bodySm, lineHeight: 20 },
});
