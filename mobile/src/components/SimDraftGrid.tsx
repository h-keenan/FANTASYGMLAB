import { swipeLockProps } from './swipeLock';
import React, { useEffect, useMemo, useRef } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import EmptyState from './EmptyState';
import { SimDraftEmblem } from './SimDraftHero';
import { DASHED_BORDER } from '../lib/dashedBorder';
import { useThemeMode } from '../context/ThemeModeContext';
import { simDraftBoardGrid, simDraftGridFocus } from '../lib/simDraft';
import { simPlayerAnatomyRef, type SimDraftState, type SimGamePlayer } from '../lib/simGame';
import { positionColor, spacing, type ThemeColors, FS, radii } from '../theme';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PlayerName from './PlayerName';

// Wide enough that a surname reads whole at 320pt (the avatar takes about 30).
const COL = 148;
const ROUND_W = 32;
// Every row is the same height, so the list can be windowed and jump straight to a round.
const ROW_H = 48;
const MAX_LIST_H = 432;

/**
 * Rounds x teams draft board. Picks are tinted by position, your column is
 * outlined and the pick on the clock has an accent ring. The grid scrolls in
 * both directions inside its own box; the screen itself never scrolls sideways.
 */
export function SimDraftGrid({ draft, teams, onOpen }: { draft: SimDraftState; teams: number; onOpen: (player: SimGamePlayer) => void }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const grid = useMemo(() => simDraftBoardGrid(draft, teams), [draft, teams]);
  const focus = useMemo(() => (draft.status === 'in_progress' ? simDraftGridFocus(grid, draft.pick_no) : null), [grid, draft.pick_no, draft.status]);
  const hScroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const rowsList = useRef<FlatList>(null);
  // The pick on the clock is scrolled into view: across to its column, down to its round.
  useEffect(() => {
    if (!focus) return;
    hScroll.current?.scrollTo({ x: Math.max(0, focus.col * COL - COL), animated: false });
    rowsList.current?.scrollToOffset({ offset: Math.max(0, focus.row * ROW_H - ROW_H), animated: false });
  }, [focus?.row, focus?.col]); // eslint-disable-line react-hooks/exhaustive-deps
  if (grid.teams.length === 0) return <EmptyState icon="grid-outline" title="No board yet" subtitle="The draft grid shows up once teams are set." />;
  const listHeight = Math.min(grid.rows.length * ROW_H, MAX_LIST_H);
  const renderRow = ({ item: row, index: i }: { item: (typeof grid.rows)[number]; index: number }) => (
    <View style={styles.row}>
      <View style={styles.round}>
        <AppText style={styles.roundText}>R{i + 1}</AppText>
      </View>
      {row.map((cell, c) => {
        const you = grid.teams[c].is_you;
        const clock = !cell.pick && cell.pickNo === draft.pick_no && draft.status === 'in_progress';
        const tint = cell.pick ? positionColor(cell.pick.player.pos, isDark, colors.borderStrong) : null;
        return (
          <View key={cell.teamId} style={[styles.cellWrap, you && { backgroundColor: colors.accentMuted }]}>
            {cell.pick ? (
              <Pressable
                onPress={() => onOpen(cell.pick!.player)}
                accessibilityRole="button"
                accessibilityLabel={`Pick ${cell.pick.pick_no}: ${cell.pick.player.name}, ${cell.pick.player.pos}`}
                style={[styles.cell, { borderLeftWidth: 3, borderLeftColor: tint ?? colors.borderStrong, backgroundColor: colors.glass }]}
              >
                <PlayerAvatarSlot player={simPlayerAnatomyRef(cell.pick.player)} tier="dense" nonInteractive="the pick button around it opens the player" />
                <View style={styles.cellText}>
                  <PlayerName name={cell.pick.player.name} style={styles.cellName} />
                  <AppText style={styles.cellMeta}>
                    {cell.pick.player.pos} · #{cell.pick.pick_no}
                  </AppText>
                </View>
              </Pressable>
            ) : (
              <View style={[styles.cell, styles.empty, clock && { borderColor: colors.accent, borderWidth: 2, borderStyle: 'solid' }]}>
                <AppText style={[styles.cellMeta, clock && { color: colors.accent }]}>{cell.pickNo ?? ''}</AppText>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
  return (
    <ScrollView ref={hScroll} horizontal {...swipeLockProps} nestedScrollEnabled style={styles.box} testID="draft-grid-scroll">
      <View>
        {/* The header row stays above the rows; only the rounds scroll (and only the visible ones are drawn). */}
        <View style={styles.row}>
          <View style={{ width: ROUND_W }} />
          {grid.teams.map((t) => (
            <View key={t.team_id} style={[styles.head, t.is_you && { borderBottomColor: colors.accent, borderBottomWidth: 3 }]}>
              <SimDraftEmblem name={t.name} you={t.is_you} />
              <AppText style={[styles.headName, t.is_you && { color: colors.accent }]}>{t.is_you ? 'You' : t.name}</AppText>
            </View>
          ))}
        </View>
        <FlatList
          ref={rowsList}
          data={grid.rows}
          renderItem={renderRow}
          keyExtractor={(_row, i) => String(i)}
          getItemLayout={(_data, index) => ({ length: ROW_H, offset: ROW_H * index, index })}
          initialNumToRender={Math.ceil(MAX_LIST_H / ROW_H) + 2}
          windowSize={5}
          nestedScrollEnabled
          style={{ height: listHeight, width: ROUND_W + grid.teams.length * COL }}
          testID="draft-grid-rows"
        />
      </View>
    </ScrollView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    box: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radii.md },
    row: { flexDirection: 'row' },
    head: { width: COL, alignItems: 'center', gap: 2, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    headName: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, width: COL - 8, textAlign: 'center' },
    round: { width: ROUND_W, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
    roundText: { fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    cellWrap: { width: COL, height: ROW_H, padding: 2 },
    cell: { height: 44, borderRadius: radii.sm, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.xs },
    cellText: { flex: 1, minWidth: 0 },
    empty: { justifyContent: 'center', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderStyle: DASHED_BORDER },
    cellName: { fontSize: FS.caption, fontWeight: '700', color: colors.textPrimary },
    cellMeta: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
