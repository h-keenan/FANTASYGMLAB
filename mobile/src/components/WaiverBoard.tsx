import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import PlayerIdentityRow from './PlayerIdentityRow';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import ToneBadge from './ToneBadge';
import { SurfaceChipPill } from './SurfaceChips';
import { injuryGapNote, waiverBoardChips } from '../lib/computedSurface';
import { ViewTabs } from './PageControlRow';
import { useThemeMode } from '../context/ThemeModeContext';
import type { WaiverPlayer } from '../lib/api';
import { waiverInjuryDisplay } from './WaiverRecommendationCard';
import {
  BOARD_CATEGORY_BLURB,
  BOARD_CHIP_LABEL,
  BOARD_PREVIEW_ITEMS,
  EXPLORE_SORT_LABEL,
  addDropLine,
  alsoLine,
  dropCostLine,
  boardColumns,
  boardHero,
  evidenceRows,
  exploreRows,
  formatDelta,
  signalsConfidence,
  signalsLine,
  sortExplore,
  usageArrow,
  type BoardCategory,
  type ExploreSort,
  type WaiverBoard,
  type WaiverBoardItem,
} from '../lib/waiverBoard';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Waiver Board (modules/waiver_board.py), app twin of web-next's components/WaiverBoard.tsx: hero, "Best move
 * today" with its evidence rows, why it won and "N of 4 signals agree", compact category cards (top 2 + see more), and the
 * "Not shown today" reasons. Every sentence comes from lib/waiverBoard.ts (identical twin).  Basic usage is free for everyone.
 */

const money = (n: number) => Math.round(n).toLocaleString('en-US');

function categoryAccent(colors: ThemeColors, category: BoardCategory): string {
  switch (category) {
    case 'block':
      return colors.warning;
    case 'stashes':
    case 'next_year':
    case 'dynasty_upside':
      return colors.success;
    case 'swap':
      return colors.textTertiary;
    default:
      return colors.accent;
  }
}

function Stat({ label, value, sub, tone, styles }: { label: string; value: string; sub?: string; tone?: string; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.stat}>
      <AppText style={styles.statLabel}>{label}</AppText>
      <AppText style={[styles.statValue, tone ? { color: tone } : null]} numberOfLines={1}>{value}</AppText>
      {sub ? <AppText style={styles.statSub} numberOfLines={1}>{sub}</AppText> : null}
    </View>
  );
}

function Identity({ item, onOpen }: { item: WaiverBoardItem; onOpen: (player: WaiverPlayer) => void }) {
  const injury = waiverInjuryDisplay(item.injury_status);
  return (
    <PlayerIdentityRow
      playerId={item.player_id}
      name={item.name}
      position={item.position}
      team={item.team}
      tier={item.tier}
      contextLine={[item.age != null ? String(item.age) : null, item.evidence.position_rank != null ? `${item.position}${item.evidence.position_rank}` : null].filter(Boolean).join(' · ')}
      injuryLabel={injury.label}
      trailingValue={money(item.value)}
      trailingCaption={item.value_delta != null ? `${formatDelta(Math.round(item.value_delta))} value` : 'value'}
      onPress={() => onOpen(item)}
    />
  );
}

function PairLine({ item, styles }: { item: WaiverBoardItem; styles: ReturnType<typeof createStyles> }) {
  const { add, drop } = item.add_drop;
  return (
    <View style={styles.pair} accessibilityLabel={addDropLine(item)} testID="board-add-drop">
      <AppText style={[styles.pairTag, styles.add]}>Add</AppText>
      <AppText style={styles.pairName}>{add.name}</AppText>
      {drop ? (
        <>
          <AppText style={[styles.pairTag, styles.drop]}>Drop</AppText>
          <AppText style={styles.pairName}>{drop.name}</AppText>
        </>
      ) : (
        <AppText style={styles.muted}>{item.add_drop.open_spot ? 'open roster spot, no cut' : 'No good drop: hold your spot'}</AppText>
      )}
    </View>
  );
}

function DropCost({ item, styles }: { item: WaiverBoardItem; styles: ReturnType<typeof createStyles> }) {
  const line = dropCostLine(item);
  return line ? <AppText style={styles.why} testID="board-drop-cost">{line}</AppText> : null;
}

/** Trending adds, the matchup and the injury gap as compact chips; the gap chip opens its note on tap. */
function BoardDataChips({ item, styles }: { item: WaiverBoardItem; styles: ReturnType<typeof createStyles> }) {
  const [open, setOpen] = useState(false);
  const chips = waiverBoardChips(item);
  const note = injuryGapNote(item);
  if (chips.length === 0) return null;
  return (
    <>
      <View style={styles.badgeRow} testID="board-data-chips">
        {chips.map((chip) =>
          chip.key === 'injury_gap' && note ? (
            <PressableScale key={chip.key} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)}>
              <SurfaceChipPill chip={{ ...chip, label: `${chip.label} ${open ? '\u25B4' : '\u25BE'}` }} testID="board-injury-chip" />
            </PressableScale>
          ) : (
            <SurfaceChipPill key={chip.key} chip={chip} testID={`board-chip-${chip.key}`} />
          ),
        )}
      </View>
      {open && note ? <AppText style={styles.why} testID="board-injury-note">{note}</AppText> : null}
    </>
  );
}

function BoardItem({ item, onOpen, styles, colors }: { item: WaiverBoardItem; onOpen: (p: WaiverPlayer) => void; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  const u = item.evidence.usage;
  const tier = item.evidence.opponent_defense_tier;
  const also = alsoLine(item);
  return (
    <View style={styles.item} testID="board-item">
      <Identity item={item} onOpen={onOpen} />
      <View style={styles.statRow}>
        <Stat styles={styles} label="Usage" value={usageArrow(u)} sub={u?.snap_delta != null ? `snaps ${u.snap_delta > 0 ? '+' : ''}${u.snap_delta}` : u?.target_share_pct != null ? `${u.target_share_pct}% tgt share` : undefined} tone={u?.direction === 'up' ? colors.success : undefined} />
        <Stat styles={styles} label="PPG" value={item.evidence.ppg != null ? item.evidence.ppg.toFixed(1) : '—'} sub="season" />
        <Stat styles={styles} label="Sched" value={tier ? tier[0].toUpperCase() + tier.slice(1) : '—'} sub={item.evidence.opponent ? `vs ${item.evidence.opponent}` : undefined} tone={tier === 'weak' ? colors.success : undefined} />
      </View>
      <BoardDataChips item={item} styles={styles} />
      <AppText style={styles.why}>{item.why}</AppText>
      <View style={styles.badgeRow}>
        {item.week_only ? <ToneBadge size="xs" label="This week only" color={colors.warning} /> : null}
        {item.stash_for ? <ToneBadge size="xs" label={`Covers ${item.stash_for.name}`} color={colors.success} /> : null}
        {item.block_for?.meet_note ? <ToneBadge size="xs" shrink label={`${item.block_for.team_name ?? 'Opponent'}: ${item.block_for.meet_note}`} color={colors.warning} /> : null}
        {item.next_year_gain ? <ToneBadge size="xs" label={`+${money(item.next_year_gain)} value next year`} color={colors.success} /> : null}
        {item.fills_future_gap ? <ToneBadge size="xs" label="Fills a future gap" color={colors.accent} /> : null}
        {item.evidence.cost.text ? <ToneBadge size="xs" shrink label={item.evidence.cost.text} color={colors.textSecondary} /> : null}
        {also ? <ToneBadge size="xs" shrink label={also} color={colors.textTertiary} /> : null}
      </View>
      <PairLine item={item} styles={styles} />
      <DropCost item={item} styles={styles} />
      <Button label="Review" variant="accentOutline" size="sm" onPress={() => onOpen(item)} />
    </View>
  );
}

function BestMove({ item, onOpen, styles, colors }: { item: WaiverBoardItem; onOpen: (p: WaiverPlayer) => void; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  return (
    <AccentCard accent={colors.accent}>
      <AppText style={styles.kicker}>{`Best move today · ${BOARD_CHIP_LABEL[item.category]}`}</AppText>
      {item.best_move_reason ? <AppText style={styles.agree} testID="best-move-reason">{item.best_move_reason}</AppText> : null}
      <Identity item={item} onOpen={onOpen} />
      <View style={styles.evidence} testID="best-move">
        {evidenceRows(item).map((r, i) => (
          <View key={r.signal} style={[styles.evidenceRow, i > 0 && styles.evidenceDivider]} testID={`evidence-${r.signal}`}>
            <AppText style={styles.evidenceLabel}>{r.label}</AppText>
            <AppText style={[styles.evidenceText, { color: r.tone === 'good' ? colors.success : colors.textSecondary }]}>
              {r.text}
            </AppText>
          </View>
        ))}
      </View>
      <View style={styles.agreeRow} testID="signals-agree">
        <AppText style={styles.agree}>{signalsLine(item)}</AppText>
        <ToneBadge size="xs" label={signalsConfidence(item)} color={colors.accent} />
      </View>
      <PairLine item={item} styles={styles} />
      <DropCost item={item} styles={styles} />
      <Button label="Review" variant="accentOutline" size="sm" onPress={() => onOpen(item)} />
    </AccentCard>
  );
}

function CategoryCard({ category, label, count, items, onOpen, styles, colors }: { category: BoardCategory; label: string; count: number; items: WaiverBoardItem[]; onOpen: (p: WaiverPlayer) => void; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const shown = open ? items : items.slice(0, BOARD_PREVIEW_ITEMS);
  return (
    <AccentCard accent={categoryAccent(colors, category)} compact>
      <View style={styles.cardHead} testID={`board-card-${category}`}>
        <AppText style={styles.cardTitle}>{label}</AppText>
        <AppText style={styles.muted}>{String(count)}</AppText>
      </View>
      <AppText style={styles.muted}>{BOARD_CATEGORY_BLURB[category]}</AppText>
      {shown.map((item) => (
        <BoardItem key={item.player_id} item={item} onOpen={onOpen} styles={styles} colors={colors} />
      ))}
      {items.length > BOARD_PREVIEW_ITEMS ? (
        <PressableScale onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={open ? 'Show less' : `See ${items.length - BOARD_PREVIEW_ITEMS} more`}>
          <AppText style={styles.more}>{open ? 'Show less' : `See ${items.length - BOARD_PREVIEW_ITEMS} more`}</AppText>
        </PressableScale>
      ) : null}
    </AccentCard>
  );
}

export function WaiverBoardSection({ board, onOpen }: { board: WaiverBoard; onOpen: (player: WaiverPlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hero = boardHero(board);
  return (
    <View style={styles.wrap} testID="waiver-board">
      <GlassCard padding="md">
        <AppText style={styles.heroTitle}>{hero.headline}</AppText>
        <AppText style={styles.why}>{hero.sub}</AppText>
        <View style={styles.badgeRow}>
          {hero.chips.map((chip) => (
            <ToneBadge key={chip} size="xs" label={chip} color={colors.accent} />
          ))}
        </View>
      </GlassCard>
      {board.best_move ? <BestMove item={board.best_move} onOpen={onOpen} styles={styles} colors={colors} /> : null}
      {boardColumns(board).map((c) => (
        <CategoryCard key={c.key} category={c.key} label={c.label} count={c.count} items={c.items} onOpen={onOpen} styles={styles} colors={colors} />
      ))}
      {board.not_shown.length > 0 ? (
        <GlassCard padding="md">
          <AppText style={styles.cardTitle}>Not shown today</AppText>
          {board.not_shown.map((n) => (
            <AppText key={n.category} style={styles.why}>
              <AppText style={styles.pairName}>{`${BOARD_CHIP_LABEL[n.category]}. `}</AppText>
              {n.reason}
            </AppText>
          ))}
        </GlassCard>
      ) : null}
    </View>
  );
}

const SORTS = Object.keys(EXPLORE_SORT_LABEL) as ExploreSort[];

/** "Explore all" header: sort tabs + the cut the "value gained" is measured against. Rows come from `exploreBoardRows`. */
export function ExploreAllHeader({ board, count, sort, onSort }: { board: WaiverBoard | null | undefined; count: number; sort: ExploreSort; onSort: (s: ExploreSort) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap}>
      <SectionHeading title={`Explore all ${count}`} />
      <AppText style={styles.muted}>
        {`Value gained is measured against your cheapest cut${board?.cut?.name ? ` (${board.cut.name})` : ''}. Roster % is not tracked, so it is not shown.`}
      </AppText>
      <ViewTabs<string> label="Sort by" options={SORTS.map((s) => EXPLORE_SORT_LABEL[s])} value={EXPLORE_SORT_LABEL[sort]} onChange={(l) => onSort(SORTS.find((s) => EXPLORE_SORT_LABEL[s] === l) ?? 'delta')} testID="waiver-explore-sort" />
    </View>
  );
}

export function exploreBoardRows(players: ReadonlyArray<WaiverPlayer>, board: WaiverBoard | null | undefined, sort: ExploreSort) {
  return sortExplore(exploreRows(players, board), sort, true);
}

/** One Explore-all row: the identity plus value, PPG, rank, schedule, gain and fit. */
export function ExploreAllRow({ row, onOpen }: { row: ReturnType<typeof exploreRows>[number]; onOpen: (p: WaiverPlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const p = row.player;
  return (
    <View style={styles.exploreRow} testID="explore-row">
      <PlayerIdentityRow
        playerId={p.player_id}
        name={p.name}
        position={p.position}
        team={p.team}
        tier={p.tier}
        trailingValue={money(row.value)}
        trailingCaption={`${formatDelta(row.delta)} gain`}
        onPress={() => onOpen(p)}
      />
      <View style={styles.statRow}>
        <Stat styles={styles} label="Usage" value={usageArrow(row.usage)} />
        <Stat styles={styles} label="PPG" value={row.ppg != null ? row.ppg.toFixed(1) : '—'} />
        <Stat styles={styles} label="Rank" value={row.rank != null ? `${p.position}${row.rank}` : '—'} />
        <Stat styles={styles} label="Sched" value={row.tier ? row.tier[0].toUpperCase() + row.tier.slice(1) : '—'} tone={row.tier === 'weak' ? colors.success : undefined} />
      </View>
      {row.fits ? <ToneBadge size="xs" label={row.fits} color={colors.accent} /> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.md, marginBottom: spacing.lg },
    heroTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    kicker: { fontSize: FS.label, fontWeight: '800', textTransform: 'uppercase', color: colors.accent, letterSpacing: 0.6 },
    why: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    muted: { fontSize: FS.label, lineHeight: 18, color: colors.textTertiary },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    cardTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    item: { gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    statRow: { flexDirection: 'row', gap: spacing.xs },
    stat: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.sm, backgroundColor: colors.glass },
    statLabel: { fontSize: FS.caption, fontWeight: '800', textTransform: 'uppercase', color: colors.textTertiary },
    statValue: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    statSub: { fontSize: FS.caption, color: colors.textTertiary },
    pair: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    pairTag: { fontSize: FS.label, fontWeight: '800' },
    add: { color: colors.success },
    drop: { color: colors.warning },
    pairName: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    more: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent, paddingVertical: spacing.xs },
    evidence: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radii.sm },
    evidenceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    evidenceDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    evidenceLabel: { fontSize: FS.caption, fontWeight: '800', textTransform: 'uppercase', color: colors.textTertiary },
    evidenceText: { fontSize: FS.label, flexShrink: 1, textAlign: 'right' },
    agreeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
    agree: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    exploreRow: { gap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  });
}
