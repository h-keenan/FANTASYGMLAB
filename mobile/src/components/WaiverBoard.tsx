import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import HeroCard from './HeroCard';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PositionBadge from './PositionBadge';
import Tag from './Tag';
import { Collapse } from './Presence';
import { SectionTitle } from './TitleKit';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import type { TagTone } from '../lib/uiPrimitives';
import { heroPickView, maxPickGain, moreCountLabel, neverPlayedChip, pickDetailChips, pickRowView, seeAllLabel, topCountLabel, WAIVER_LIST_SHOWN, WAIVER_PICK_COPY, type PickTone } from '../lib/waiverPickView';
import CompactPlayerCard from './CompactPlayerCard';
import CompactModule from './CompactModule';
import GlassCard from './GlassCard';
import PlayerIdentityRow from './PlayerIdentityRow';
import SectionHeading from './SectionHeading';
import ToneBadge from './ToneBadge';
import { SurfaceChipPill } from './SurfaceChips';
import { injuryGapNote, waiverBoardChips, type SurfaceChip } from '../lib/computedSurface';
import { ListSummary } from './ListControls';
import { useThemeMode } from '../context/ThemeModeContext';
import type { WaiverPlayer } from '../lib/api';
import {
  BOARD_CATEGORY_BLURB,
  BOARD_CHIP_LABEL,
  EXPLORE_SORT_LABEL,
  addDropLine,
  dropCostLine,
  boardColumns,
  boardHero,
  evidenceRows,
  exploreRows,
  formatDelta,
  signalsConfidence,
  bestMoveReason,
  signalsLine,
  sortExplore,
  stashSlot,
  usageArrow,
  type BoardCategory,
  type ExploreSort,
  type WaiverBoard,
  type WaiverBoardItem,
  type WaiverBoardPlayerRef,
} from '../lib/waiverBoard';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Waiver Board (modules/waiver_board.py), app twin of web-next's components/WaiverBoard.tsx: hero, "Best move
 * today" with its evidence rows, why it won and "N of 4 signals agree", compact category cards (top 2 + see more), and the
 * "Not shown today" reasons. Every sentence comes from lib/waiverBoard.ts (identical twin).  Basic usage is free for everyone.
 */

const money = (n: number) => Math.round(n).toLocaleString('en-US');

/** One add or drop player on the shared compact player card: avatar, "J. Surname", position, opens the quick view. */
function PairPlayer({ p, testID, styles }: { p: WaiverBoardPlayerRef; testID: string; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.pairPlayer}>
      <CompactPlayerCard player={{ id: p.player_id, name: p.name ?? 'Unknown player', position: p.position }} shortName testID={testID} />
    </View>
  );
}

function PairLine({ item, styles }: { item: WaiverBoardItem; styles: ReturnType<typeof createStyles> }) {
  const { add, drop } = item.add_drop;
  return (
    <View style={styles.pair} accessibilityLabel={addDropLine(item)} testID="board-add-drop">
      <AppText style={[styles.pairTag, styles.add]}>Add</AppText>
      <PairPlayer p={add} testID="board-add-player" styles={styles} />
      {drop ? (
        <>
          <AppText style={[styles.pairTag, styles.drop]}>Drop</AppText>
          <PairPlayer p={drop} testID="board-drop-player" styles={styles} />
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
function BoardDataChips({ item, chips, styles }: { item: WaiverBoardItem; chips: SurfaceChip[]; styles: ReturnType<typeof createStyles> }) {
  const [open, setOpen] = useState(false);
  const note = injuryGapNote(item);
  if (chips.length === 0) return null;
  return (
    <>
      <View style={styles.badgeRow} testID="board-data-chips">
        {chips.map((chip) =>
          chip.key === 'injury_gap' && note ? (
            <Button key={chip.key} label={`${chip.label} ${open ? '\u25B4' : '\u25BE'}`} variant="ghost" size="sm" expanded={open} testID="board-injury-chip" onPress={() => setOpen((o) => !o)} />
          ) : (
            <SurfaceChipPill key={chip.key} chip={chip} testID={`board-chip-${chip.key}`} />
          ),
        )}
      </View>
      {open && note ? <AppText style={styles.why} testID="board-injury-note">{note}</AppText> : null}
    </>
  );
}

const TAG_TONE: Record<PickTone, TagTone> = { positive: 'positive', caution: 'caution', accent: 'accent', neutral: 'neutral' };

type Styles = ReturnType<typeof createStyles>;

function WhyBlock({ item, reason, styles, colors }: { item: WaiverBoardItem; reason: string | null; styles: Styles; colors: ThemeColors }) {
  return (
    <View style={{ gap: spacing.sm }} testID="best-move">
      {reason ? <AppText style={styles.agree} testID="best-move-reason">{reason}</AppText> : null}
      <View style={styles.evidence}>
        {evidenceRows(item).map((r, i) => (
          <View key={r.signal} style={[styles.evidenceRow, i > 0 && styles.evidenceDivider]} testID={`evidence-${r.signal}`}>
            <AppText style={styles.evidenceLabel}>{r.label}</AppText>
            <AppText style={[styles.evidenceText, { color: r.tone === 'good' ? colors.success : colors.textSecondary }]}>{r.text}</AppText>
          </View>
        ))}
      </View>
      <View style={styles.agreeRow} testID="signals-agree">
        <AppText style={styles.agree}>{signalsLine(item)}</AppText>
        <Tag label={signalsConfidence(item)} tone="accent" />
      </View>
      <PairLine item={item} styles={styles} />
      <DropCost item={item} styles={styles} />
    </View>
  );
}

/** The one recommended pickup: photo, name, green value gain, drop-versus-add split bar, one Review add button. Twin of web BestAddHero. */
function BestAddHero({ item, reason, onOpen, styles, colors }: { item: WaiverBoardItem; reason: string | null; onOpen: (p: WaiverPlayer) => void; styles: Styles; colors: ThemeColors }) {
  const [why, setWhy] = useState(false);
  const view = heroPickView(item, abbreviatePlayerName);
  return (
    <HeroCard
      kicker={WAIVER_PICK_COPY.heroKicker}
      player={{ id: item.player_id, name: item.name ?? 'Player', position: item.position, team: item.team, age: item.age, tier: item.tier }}
      title={view.title}
      subtitle={view.subtitle}
      leading={<PlayerAvatarSlot player={{ id: item.player_id, name: item.name ?? 'Player', position: item.position, team: item.team, age: item.age, tier: item.tier }} tier="sheet" />}
      stats={view.gain ? [{ value: view.gain.value, label: view.gain.label, money: true }] : undefined}
      primaryLabel={WAIVER_PICK_COPY.reviewAdd}
      onPrimary={() => onOpen(item)}
      testID="best-add-hero"
    >
      {view.split ? (
        <View style={{ gap: 6 }} testID="best-add-split">
          <View style={styles.splitLabels}>
            <AppText style={styles.muted}>{view.split.dropLabel}</AppText>
            <AppText style={[styles.muted, { color: colors.success, fontWeight: '700' }]}>{view.split.addLabel}</AppText>
          </View>
          <View style={styles.splitTrack} accessible accessibilityRole="image" accessibilityLabel={`${view.split.dropLabel}. ${view.split.addLabel}.`}>
            <View style={[styles.splitDrop, { width: `${Math.round(view.split.dropFraction * 100)}%`, backgroundColor: colors.textTertiary }]} />
            <View style={[styles.splitAdd, { backgroundColor: colors.success }]} />
          </View>
        </View>
      ) : null}
      <Button label={why ? WAIVER_PICK_COPY.whyHide : WAIVER_PICK_COPY.whyToggle} variant="ghost" expanded={why} testID="best-add-why-toggle" onPress={() => setWhy((o) => !o)} />
      <Collapse open={why}>
        <WhyBlock item={item} reason={reason} styles={styles} colors={colors} />
      </Collapse>
    </HeroCard>
  );
}

/** One pick: photo, name and position, value, gain chip, matchup chip, Review, gain bar; expands in place for the why. Twin of web PickCard. */
function PickCard({ item, maxGain, onOpen, styles, colors }: { item: WaiverBoardItem; maxGain: number; onOpen: (p: WaiverPlayer) => void; styles: Styles; colors: ThemeColors }) {
  const [open, setOpen] = useState(false);
  const view = pickRowView(item, abbreviatePlayerName, maxGain);
  const chips = waiverBoardChips(item);
  const matchup = chips.find((c) => c.key === 'matchup');
  const rest = chips.filter((c) => c.key !== 'matchup');
  const detail = pickDetailChips(item);
  const neverPlayed = neverPlayedChip(item);
  return (
    <GlassCard padding="md" testID="board-item">
      <PlayerTap player={{ id: item.player_id, name: item.name ?? 'Player', position: item.position, team: item.team, age: item.age, tier: item.tier }}>
      <View style={styles.pickHead}>
        <PlayerAvatarSlot player={{ id: item.player_id, name: item.name ?? 'Player', position: item.position, team: item.team, age: item.age, tier: item.tier }} tier="card" />
        <View style={styles.pickText}>
          <View style={styles.pickNameRow}>
            <AppText style={styles.pickName}>{view.title}</AppText>
            <PositionBadge position={item.position} />
          </View>
          <AppText style={styles.pickSub}>{view.sub}</AppText>
        </View>
        <View style={styles.pickValue}>
          <AppText style={styles.pickValueNum}>{view.value}</AppText>
          <AppText style={styles.pickSub}>{view.valueLabel}</AppText>
        </View>
      </View>
      </PlayerTap>
      <View style={styles.chipRow}>
        {view.gain ? <Tag label={view.gain.label} tone={TAG_TONE[view.gain.tone]} testID="pick-gain" /> : null}
        {neverPlayed ? <Tag label={neverPlayed.label} tone={TAG_TONE[neverPlayed.tone]} testID="pick-never-played" /> : null}
        {matchup ? <SurfaceChipPill chip={matchup} testID="board-chip-matchup" /> : null}
        <View style={{ flex: 1 }} />
        <Button label={WAIVER_PICK_COPY.review} variant="secondary" size="sm" onPress={() => onOpen(item)} />
      </View>
      {view.gainFill > 0 ? (
        <View style={styles.gainTrack} accessible accessibilityRole="image" accessibilityLabel={`Value gain ${view.gain?.label ?? ''}`}>
          <View style={[styles.gainFill, { width: `${Math.round(view.gainFill * 100)}%`, backgroundColor: colors.success }]} />
        </View>
      ) : null}
      <Collapse open={open}>
        <View style={styles.detail} testID="board-item-detail">
          <AppText style={styles.detailText}>{item.why}</AppText>
          {detail.length > 0 ? (
            <View style={styles.badgeRow}>
              {detail.map((chip) => <Tag key={chip.label} label={chip.label} tone={TAG_TONE[chip.tone]} />)}
            </View>
          ) : null}
          <BoardDataChips item={item} chips={rest} styles={styles} />
          <PairLine item={item} styles={styles} />
          <DropCost item={item} styles={styles} />
        </View>
      </Collapse>
      <Button label={open ? WAIVER_PICK_COPY.showFewer : WAIVER_PICK_COPY.expandHint} variant="ghost" size="sm" expanded={open} testID="board-item-toggle" onPress={() => setOpen((o) => !o)} />
    </GlassCard>
  );
}

/** A pickup list: title with "top 3 of N", the top three picks and a "See all N" row that expands the rest in place. Twin of web PickList. */
function PickList({ category, label, items, count, onOpen, styles, colors }: { category: BoardCategory; label: string; items: WaiverBoardItem[]; count: number; onOpen: (p: WaiverPlayer) => void; styles: Styles; colors: ThemeColors }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const maxGain = maxPickGain(items);
  const total = items.length;
  const canExpand = total > WAIVER_LIST_SHOWN;
  const head = canExpand ? items.slice(0, WAIVER_LIST_SHOWN) : items;
  const rest = canExpand ? items.slice(WAIVER_LIST_SHOWN) : [];
  const top = topCountLabel(total);
  const expandText = seeAllLabel(label.toLowerCase(), total, WAIVER_LIST_SHOWN, open);
  const buttonLabel = [expandText, moreCountLabel(total)].filter((part) => part && !open).join('  ') || (expandText ?? '');
  return (
    <View style={{ gap: spacing.sm }} testID={`board-card-${category}`}>
      <SectionTitle icon="addDrop" topic="waivers" right={<AppText style={styles.count}>{open && canExpand ? `all ${total}` : (top ?? String(count))}</AppText>}>{label}</SectionTitle>
      <AppText style={styles.muted}>{BOARD_CATEGORY_BLURB[category]}</AppText>
      {head.map((item) => <PickCard key={item.player_id} item={item} maxGain={maxGain} onOpen={onOpen} styles={styles} colors={colors} />)}
      {canExpand ? (
        <Collapse open={open}>
          <View style={{ gap: spacing.md }}>
            {rest.map((item) => <PickCard key={item.player_id} item={item} maxGain={maxGain} onOpen={onOpen} styles={styles} colors={colors} />)}
          </View>
        </Collapse>
      ) : null}
      {canExpand ? (
        <Button label={buttonLabel} variant="ghost" expanded={open} accessibilityLabel={expandText ?? undefined} testID={`board-card-${category}-expand`} onPress={() => setOpen((o) => !o)} />
      ) : null}
    </View>
  );
}

export function WaiverBoardSection({ board, onOpen }: { board: WaiverBoard; onOpen: (player: WaiverPlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hero = boardHero(board);
  const stash = stashSlot(board);
  const visible = boardColumns(board).filter((c) => c.items.length > 0);
  return (
    <View style={styles.wrap} testID="waiver-board">
      {board.best_move ? (
        <BestAddHero item={board.best_move} reason={bestMoveReason(board)} onOpen={onOpen} styles={styles} colors={colors} />
      ) : (
        // Nothing beats the roster: ONE short line, then straight to the useful lists. The long explanation sits in the closed "Why" row below.
        <AppText style={styles.heroTitle} testID="board-empty-line">{hero.headline}</AppText>
      )}
      <AppText style={styles.muted} testID="board-hero-chips">{hero.chips.join(' · ')}</AppText>
      {stash ? (
        <GlassCard padding="md">
          <View testID="board-stash-slot">
            <Tag label={stash.label} tone="accent" />
            <AppText style={styles.cardTitle}>{stash.name}</AppText>
            <AppText style={styles.why}>{stash.sub}</AppText>
            {stash.why ? <AppText style={styles.why}>{stash.why}</AppText> : null}
          </View>
        </GlassCard>
      ) : null}
      {visible.map((c) => (
        <PickList key={c.key} category={c.key} label={c.label} items={c.items} count={c.count} onOpen={onOpen} styles={styles} colors={colors} />
      ))}
      {board.not_shown.length > 0 ? (
        <CompactModule
          id="waivers.not-shown"
          testID="board-not-shown"
          title={board.total === 0 ? 'Why nothing made the list' : 'Not shown today'}
          label={board.total === 0 ? 'Why nothing made the list' : 'Not shown today'}
          icon="info"
          tone="muted"
          parts={[{ key: 'n', text: `${board.not_shown.length} ${board.not_shown.length === 1 ? 'reason' : 'reasons'}` }]}
        >
          {board.total === 0 ? <AppText style={styles.why}>{hero.sub}</AppText> : null}
          {board.not_shown.map((n) => (
            <AppText key={n.category} style={styles.why}>
              <AppText style={styles.pairName}>{`${BOARD_CHIP_LABEL[n.category]}. `}</AppText>
              {n.reason}
            </AppText>
          ))}
        </CompactModule>
      ) : null}
    </View>
  );
}

function Stat({ label, value, tone, styles }: { label: string; value: string; tone?: string; styles: Styles }) {
  return (
    <View style={styles.stat}>
      <AppText style={styles.statLabel}>{label}</AppText>
      <AppText style={[styles.statValue, tone ? { color: tone } : null]} numberOfLines={1}>{value}</AppText>
    </View>
  );
}

const SORTS = Object.keys(EXPLORE_SORT_LABEL) as ExploreSort[];

/** "Explore all" header: sort tabs + the cut the "value gained" is measured against. Rows come from `exploreBoardRows`. */
export function ExploreAllHeader({ board, count, position, sort, onSort }: { board: WaiverBoard | null | undefined; count: number | null; position?: string; sort: ExploreSort; onSort: (s: ExploreSort) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap}>
      <SectionHeading title="Explore all" />
      <AppText style={styles.muted}>
        {`Value gained is measured against your cheapest cut${board?.cut?.name ? ` (${board.cut.name})` : ''}. Roster % is not tracked, so it is not shown.`}
      </AppText>
      <ListSummary<ExploreSort> count={count} position={position} sort={{ value: sort, options: SORTS.map((s) => ({ value: s, label: EXPLORE_SORT_LABEL[s] })), onChange: onSort, label: 'Sort by' }} testID="waiver-explore-sort" />
    </View>
  );
}

export function exploreBoardRows(players: ReadonlyArray<WaiverPlayer>, board: WaiverBoard | null | undefined, sort: ExploreSort) {
  return sortExplore(exploreRows(players, board), sort, true);
}

/** One Explore-all row: the identity plus value, PPG, rank, schedule, gain and fit. */
export function ExploreAllRow({ row, onOpen, first = false, last = false }: { row: ReturnType<typeof exploreRows>[number]; onOpen: (p: WaiverPlayer) => void; first?: boolean; last?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const p = row.player;
  return (
    <View style={[styles.exploreRow, first && styles.exploreRowFirst, last && styles.exploreRowLast]} testID="explore-row">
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
    kicker: { fontSize: FS.label, fontWeight: '800', color: colors.accent, letterSpacing: 0.1 },
    why: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    muted: { fontSize: FS.label, lineHeight: 18, color: colors.textTertiary },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    cardTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    item: { gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    statRow: { flexDirection: 'row', gap: spacing.xs },
    stat: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.sm, backgroundColor: colors.glass },
    statLabel: { fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    statValue: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    statSub: { fontSize: FS.caption, color: colors.textTertiary },
    pair: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    pairTag: { fontSize: FS.label, fontWeight: '800' },
    add: { color: colors.success },
    drop: { color: colors.warning },
    pairPlayer: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0 },
    pairName: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    more: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent, paddingVertical: spacing.xs },
    evidence: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radii.sm },
    evidenceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    evidenceDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    evidenceLabel: { fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    evidenceText: { fontSize: FS.label, flexShrink: 1, textAlign: 'right' },
    agreeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
    agree: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    splitLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
    splitTrack: { flexDirection: 'row', height: 10, gap: 3 },
    splitDrop: { height: 10, borderTopLeftRadius: 5, borderBottomLeftRadius: 5, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
    splitAdd: { flex: 1, height: 10, borderTopLeftRadius: 3, borderBottomLeftRadius: 3, borderTopRightRadius: 5, borderBottomRightRadius: 5 },
    pickHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    pickText: { flex: 1, minWidth: 0, gap: 2 },
    pickNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    pickName: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    pickSub: { fontSize: FS.label, color: colors.textSecondary },
    pickValue: { alignItems: 'flex-end' },
    pickValueNum: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    gainTrack: { height: 7, borderRadius: 4, backgroundColor: colors.glass, overflow: 'hidden' },
    gainFill: { height: 7, borderRadius: 4 },
    detail: { gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    detailText: { fontSize: FS.body, lineHeight: 22, color: colors.textPrimary },
    // One grouped glass surface made of the rows themselves (first/last round the corners): no blur per row in a scrolling list.
    exploreRow: { gap: spacing.xs, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.glass, borderLeftWidth: StyleSheet.hairlineWidth * 1.5, borderRightWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    exploreRowFirst: { borderTopWidth: StyleSheet.hairlineWidth * 1.5, borderTopLeftRadius: radii.md, borderTopRightRadius: radii.md },
    exploreRowLast: { borderBottomWidth: StyleSheet.hairlineWidth * 1.5, borderBottomColor: colors.glassBorder, borderBottomLeftRadius: radii.md, borderBottomRightRadius: radii.md },
  });
}
