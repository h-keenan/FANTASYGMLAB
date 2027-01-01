import { winChancePercent } from '../lib/displayFormat';
import ProgressiveRows from './ProgressiveRows';
import TeamNameLink from './TeamNameLink';
import { WeatherNoteLine } from './CaveatChip';
import { weatherNote } from '../lib/computedSurface';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';

import AppText from './AppText';
import PlayerName from './PlayerName';
import { PlayerCard } from './PlayerCardKit';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import SegmentedTabBar from './SegmentedTabBar';
import TickNumber from './TickNumber';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { MatchupSide, MatchupWinProbability } from '../lib/api';
import { changedPlayerIds, slotTotals, sortSlots, type SlotComparison, type SlotSortMode } from '../lib/lineupSlots';
import { freshnessLabel } from '../lib/liveScores';
import { formatSigned, type LineupPlayer } from '../lib/matchupPresentation';
import { headlinePoints, playerCardAriaLabel, playerGameStatusLine, playerStatusChips, trendVsProjection, type ChipTone } from '../lib/playerCard';
import { probabilityColor } from '../lib/verdictToneTheme';
import { marginNowLabel } from '../lib/matchupModules';
import { percentWord } from '../lib/verdictTone';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { Collapse } from './Presence';
import Icon from './Icon';
import type { IconName } from '../lib/iconNames';

/**
 * Two-sided, slot-by-slot lineup comparison for phones: my player card, a
 * center slot strip (label + mini win bar + lead), then the opponent's card,
 * per slot. Slot logic: lib/lineupSlots.ts (shared with web). Twin of
 * web-next's MatchupLineup.tsx.
 */

export function usePointPulses(slots: SlotComparison[]): Map<string, number> {
  const previous = useRef<SlotComparison[] | null>(null);
  const [pulses, setPulses] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    const changed = changedPlayerIds(previous.current, slots);
    previous.current = slots;
    if (changed.size === 0) return;
    setPulses((current) => {
      const next = new Map(current);
      for (const id of changed) next.set(id, (next.get(id) ?? 0) + 1);
      return next;
    });
  }, [slots]);
  return pulses;
}

function leadColor(colors: ThemeColors, value: number): string {
  if (Math.abs(value) < 0.05) return colors.textTertiary;
  // Trailing is muted, never red (owner rule: no red values); only leading is green.
  return value > 0 ? colors.successText : colors.textTertiary;
}

export function ComparisonHeader({
  mine,
  opponent,
  slots,
  odds,
  ageSeconds,
  live,
  sort,
  onSort,
  leagueId,
  leagueName,
}: {
  leagueId?: string | null;
  leagueName?: string;
  mine: MatchupSide;
  opponent: MatchupSide;
  slots: SlotComparison[];
  odds: MatchupWinProbability | null | undefined;
  ageSeconds?: number | null;
  live: boolean;
  sort: SlotSortMode;
  onSort: (mode: SlotSortMode) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const totals = slotTotals(slots);
  const showFinal = slots.some((slot) => slot.remaining >= 1);
  // Only a game that is over is certain; until then the chance stays between 1% and 99%.
  const decided = slots.length > 0 && slots.every((slot) => slot.remaining <= 0);
  const pct = odds?.available === true ? winChancePercent(odds.probability, decided) : null;
  const leads = slots.filter((slot) => slot.leader === 'mine').length;
  const trails = slots.filter((slot) => slot.leader === 'opponent').length;
  const hasDeciding = slots.some((slot) => slot.decides);
  return (
    <View style={{ gap: spacing.sm }} testID="comparison-header">
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={mine.roster_id} name={mine.team_name || 'You'} avatarId={mine.avatar_url} textStyle={[styles.teamName, { color: colors.accent }]} />
          <TickNumber value={totals.mineNow} variant="roll" style={styles.total} />
          {showFinal ? <AppText style={styles.sub}>{`Proj final ${totals.mineFinal.toFixed(1)}`}</AppText> : null}
        </View>
        <View style={{ alignItems: 'center', gap: 4 }}>
          {pct != null ? (
            <AppText style={[styles.winPct, { color: probabilityColor(colors, pct / 100) }]}>{`${pct}% win · ${percentWord(pct)}`}</AppText>
          ) : null}
          <ToneBadge
            label={marginNowLabel(totals.marginNow, formatSigned(totals.marginNow))}
            color={leadColor(colors, totals.marginNow)}
          />
        </View>
        <View style={[styles.flex, { alignItems: 'flex-end' }]}>
          <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={opponent.roster_id} name={opponent.team_name || 'Opponent'} avatarId={opponent.avatar_url} textStyle={[styles.teamName, { color: colors.textPrimary }]} alignEnd />
          <TickNumber value={totals.opponentNow} variant="roll" style={styles.total} />
          {showFinal ? <AppText style={styles.sub}>{`Proj final ${totals.opponentFinal.toFixed(1)}`}</AppText> : null}
        </View>
      </View>
      <AppText style={styles.sub} accessibilityLiveRegion="polite" announce={false}>
        {`You lead ${leads} slot${leads === 1 ? '' : 's'}, trail ${trails}`}
        {ageSeconds != null ? ` · ${freshnessLabel(ageSeconds)}` : live ? ' · Live' : ''}
      </AppText>
      {hasDeciding ? (
        <SegmentedTabBar
          options={[
            { key: 'lineup' as const, label: 'Lineup order' },
            { key: 'decisive' as const, label: 'Deciding first' },
          ]}
          active={sort}
          onChange={onSort}
        />
      ) : null}
    </View>
  );
}

/** Status as color AND shape: live = filled dot, upcoming = hollow ring, final = check, bye = dash, out = x. */
const STATUS_ICON: Record<string, IconName> = { live: 'dot', upcoming: 'dot-outline', final: 'check', out: 'close' };

function dotColor(colors: ThemeColors, tone: ChipTone): string {
  switch (tone) {
    case 'success':
      return colors.successFill;
    case 'danger':
      return colors.danger;
    case 'warning':
      return colors.warning;
    case 'accent':
      return colors.accent;
    default:
      return colors.textTertiary;
  }
}

function CompactSide({
  cell,
  mirror,
  emphasis,
  pulseKey,
  onPress,
  onOpenPlayer,
  expanded = false,
}: {
  cell: SlotComparison['mine'];
  /** Set while the row's own tap is the swap: the photo and the name still open the Player Quick View. */
  onOpenPlayer?: () => void;
  expanded?: boolean;
  mirror: boolean;
  emphasis: 'win' | 'lose' | 'even';
  pulseKey: number;
  onPress?: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (cell.kind === 'none') return <View style={styles.flex} />;
  if (cell.kind === 'empty') {
    // With a handler the empty slot is a real button that opens the same options sheet as a filled one.
    return onPress ? (
      <PressableScale style={styles.emptyButton} onPress={onPress} accessibilityRole="button" accessibilityLabel="Fill this slot" testID="lineup-empty-slot">
        <AppText style={[styles.empty, { color: colors.accent }]}>Empty, tap to fill</AppText>
      </PressableScale>
    ) : (
      <View style={styles.flex}>
        <AppText style={styles.empty}>Empty slot</AppText>
      </View>
    );
  }
  const card = cell.card;
  const head = headlinePoints(card);
  const trend = trendVsProjection(card);
  const gameLine = playerGameStatusLine(card);
  const live = card.gameStatus === 'in_progress';
  const chips = playerStatusChips(card);
  const primary = chips[0];
  const flag = chips.find((chip) => chip.kind === 'questionable' || chip.kind === 'doubtful');
  const align = mirror ? 'flex-end' : 'flex-start';
  const identityZone = (node: React.ReactNode, fill = false) =>
    onOpenPlayer ? (
      <PressableScale
        onPress={onOpenPlayer}
        accessibilityRole="button"
        accessibilityLabel={`Open ${card.name}`}
        style={fill ? { alignSelf: mirror ? 'flex-end' : 'flex-start' } : undefined}
      >
        {node}
      </PressableScale>
    ) : (
      node
    );
  // verdict-color-ok: live-scoring projected-final move, not a usage state; below projection stays muted, never red
  const trendColor = trend && trend.dir === 'up' ? colors.successText : colors.textTertiary;
  return (
    <PressableScale
      style={[
        styles.flex,
        styles.side,
        mirror && { flexDirection: 'row-reverse' },
        emphasis === 'win' && { backgroundColor: colors.accentMuted },
        live && { backgroundColor: colors.accentMuted, borderWidth: 1, borderColor: colors.accent },
      ]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={playerCardAriaLabel(card)}
    >
      {pulseKey > 0 ? <PulseRing pulseKey={pulseKey} /> : null}
      {identityZone(<PlayerAvatar playerId={card.playerId} tier={card.tier} size={36} name={card.name} position={card.position} team={card.team} />)}
      <View style={[styles.flex, { alignItems: align, gap: 1 }]}>
        {identityZone(<PlayerName short name={card.name} style={[styles.sideName, mirror && { textAlign: 'right' }]} />, true)}
        <View style={[styles.statusRow, mirror && { flexDirection: 'row-reverse' }]}>
          {primary ? (
            primary.kind === 'bye' ? (
              <AppText style={[styles.statusText, { color: dotColor(colors, primary.tone) }]} accessibilityLabel={primary.label}>
                –
              </AppText>
            ) : (
              <View accessible accessibilityLabel={primary.label}>
                <Icon name={STATUS_ICON[primary.kind] ?? 'dot'} size="sm" color={dotColor(colors, primary.tone)} />
              </View>
            )
          ) : null}
          {flag ? <AppText style={[styles.statusText, { color: dotColor(colors, flag.tone) }]}>{flag.kind === 'doubtful' ? 'D' : 'Q'}</AppText> : null}
          {gameLine ? <AppText style={[styles.statusText, { fontSize: FS.caption, color: colors.textSecondary }]} testID="compact-game-line">{gameLine}</AppText> : null}
        </View>
        {live && expanded && card.statLine ? (
          <AppText style={[styles.statusText, { fontSize: FS.caption, color: colors.textTertiary, textAlign: mirror ? 'right' : 'left' }]} testID="compact-stat-line">
            {card.statLine}
          </AppText>
        ) : null}
        <View style={{ alignItems: align }}>
          {head.value != null && head.kind === 'pts' ? (
            <TickNumber
              value={head.value}
              variant="roll"
              style={[styles.sidePoints, { color: emphasis === 'lose' && !live ? colors.textTertiary : colors.textPrimary }]}
            />
          ) : (
            <AppText style={[styles.sidePoints, { color: colors.textTertiary }]}>{card.bye || card.out ? '0.0' : '—'}</AppText>
          )}
          {card.projectedFinal != null ? (
            <View style={styles.statusRow} testID="compact-proj-final">
              {trend && (trend.dir === 'up' || trend.dir === 'down') ? <Icon name={trend.dir === 'up' ? 'trend-up' : 'trend-down'} size="sm" color={trendColor} /> : null}
              <AppText style={[styles.statusText, { color: trendColor }]}>
                {trend && trend.dir !== 'up' && trend.dir !== 'down' ? '–' : ''}
                {card.projectedFinal.toFixed(1)} proj
              </AppText>
            </View>
          ) : head.kind === 'proj' ? (
            <AppText style={[styles.statusText, { color: colors.textTertiary }]} testID="compact-pregame-proj">{head.value?.toFixed(1)} proj</AppText>
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
}

function PulseRing({ pulseKey }: { pulseKey: number }) {
  const { colors } = useThemeMode();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    opacity.setValue(0.85);
    Animated.timing(opacity, { toValue: 0, duration: 1400, useNativeDriver: true }).start();
  }, [pulseKey, opacity]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { borderRadius: radii.md, borderWidth: 2, borderColor: colors.successFill, opacity }]}
    />
  );
}

/** The applied forecast-weather reason (and the points it cost) on a starter's own projection; null when none applied. */
function sourceWeatherNote(source: unknown) {
  const projection = (source as { projection?: { point_estimate?: number | null; weather?: { applied?: boolean; reason?: string | null; points_before?: number | null } | null } | null }).projection;
  return weatherNote(projection?.weather, projection?.point_estimate);
}

/** Phone row: [my player] [slot label + lead bar + margin, tap to expand] [opponent mirrored]. */
export function SlotRow({
  slot,
  pulses,
  onPressPlayer,
  onEditMine,
  open,
  onToggle,
}: {
  slot: SlotComparison;
  pulses: Map<string, number>;
  onPressPlayer: (player: LineupPlayer) => void;
  onEditMine?: () => void;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const emphasis = (side: 'mine' | 'opponent') =>
    slot.leader == null || slot.leader === 'tie' ? 'even' : slot.leader === side ? 'win' : 'lose';
  const pulse = (cell: SlotComparison['mine']) => (cell.kind === 'player' && cell.card.playerId ? (pulses.get(cell.card.playerId) ?? 0) : 0);
  const lead = slot.leader === 'mine' ? slot.margin : slot.leader === 'opponent' ? -slot.margin : 0;
  const share = slot.barShare;
  return (
    <View
      style={[styles.slotRow, slot.decides && { borderColor: colors.warning, backgroundColor: colors.warningMuted }]}
      testID="slot-row"
    >
      <View style={styles.compactGrid}>
        <CompactSide
          cell={slot.mine}
          mirror={false}
          emphasis={emphasis('mine')}
          pulseKey={pulse(slot.mine)}
          expanded={open}
          onPress={onEditMine ?? (slot.mine.kind === 'player' ? () => onPressPlayer((slot.mine as { source: LineupPlayer }).source) : undefined)}
          onOpenPlayer={onEditMine && slot.mine.kind === 'player' ? () => onPressPlayer((slot.mine as { source: LineupPlayer }).source) : undefined}
        />
        <PressableScale
          style={styles.compactCenter}
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${slot.label} details`}
        >
          <PositionBadge position={slot.slot} label={slot.label} />
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${share ?? 50}%`, opacity: share == null ? 0.25 : 1 }]} />
          </View>
          <AppText style={[styles.leadSmall, { color: leadColor(colors, lead) }]}>
            {slot.leader == null ? '—' : slot.leader === 'tie' ? 'Even' : formatSigned(lead)}
            {' '}<Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={leadColor(colors, lead)} />
          </AppText>
        </PressableScale>
        <CompactSide
          cell={slot.opponent}
          mirror
          emphasis={emphasis('opponent')}
          pulseKey={pulse(slot.opponent)}
          expanded={open}
          onPress={slot.opponent.kind === 'player' ? () => onPressPlayer((slot.opponent as { source: LineupPlayer }).source) : undefined}
        />
      </View>
      <Collapse open={open}>
        <View style={{ gap: 6, paddingTop: 6 }} testID="slot-expanded">
          {([['mine', slot.mine], ['opponent', slot.opponent]] as const).map(([side, cell]) =>
            cell.kind === 'player' ? (
              <View key={side} style={{ gap: 4 }}>
                <PlayerCard
                  variant="matchup"
                  model={cell.card}
                  emphasis={emphasis(side)}
                  sideTag={side === 'mine' ? 'you' : 'opp'}
                  onPress={() => onPressPlayer(cell.source)}
                />
                <WeatherNoteLine note={sourceWeatherNote(cell.source)} />
              </View>
            ) : null,
          )}
        </View>
      </Collapse>
    </View>
  );
}

function Legend() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const items: [string, string, string][] = [
    ['live', 'LIVE', colors.successText],
    ['upcoming', 'UPCOMING', colors.accent],
    ['final', 'FINAL', colors.textTertiary],
    ['bye', 'BYE', colors.warning],
    ['out', 'OUT', colors.danger],
  ];
  return (
    <View style={styles.legend}>
      {items.map(([kind, label, color]) => (
        <View key={label} style={styles.statusRow}>
          {STATUS_ICON[kind] ? <Icon name={STATUS_ICON[kind]} size="sm" color={color} /> : <AppText style={[styles.statusText, { color }]}>–</AppText>}
          <AppText style={styles.statusText}>{label}</AppText>
        </View>
      ))}
      <AppText style={styles.statusText}>DECIDES = amber ring · tap middle to expand</AppText>
    </View>
  );
}

export function SlotList({
  slots,
  sort,
  onPressPlayer,
  planEditIndex,
}: {
  slots: SlotComparison[];
  sort: SlotSortMode;
  onPressPlayer: (player: LineupPlayer) => void;
  planEditIndex?: (slot: SlotComparison) => (() => void) | undefined;
}) {
  const pulses = usePointPulses(slots);
  const ordered = useMemo(() => sortSlots(slots, sort), [slots, sort]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <View style={{ gap: spacing.xs }}>
      <Legend />
      <ProgressiveRows
        items={ordered}
        initial={6}
        step={6}
        rowHeight={72}
        renderItem={(slot) => (
          <SlotRow
            key={slot.key}
            slot={slot}
            pulses={pulses}
            onPressPlayer={onPressPlayer}
            onEditMine={planEditIndex?.(slot)}
            open={openKey === slot.key}
            onToggle={() => setOpenKey((current) => (current === slot.key ? null : slot.key))}
          />
        )}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // A full-size tap target, not just the height of its one line of text.
    emptyButton: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
    flex: { flex: 1, minWidth: 0 },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    teamName: { fontSize: FS.caption, fontWeight: '700' },
    total: { fontSize: FS.headline, fontWeight: '800', lineHeight: 32, color: colors.textPrimary },
    sub: { fontSize: FS.caption, color: colors.textTertiary },
    winPct: { fontSize: FS.label, fontWeight: '800' },
    slotRow: {
      gap: 6,
      padding: 2,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    compactGrid: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    compactCenter: { width: 52, alignItems: 'center', gap: 4 },
    side: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs, paddingHorizontal: 3, borderRadius: radii.md },
    sideName: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary, alignSelf: 'stretch' },
    sidePoints: { fontSize: FS.titleSm, fontWeight: '800', fontVariant: ['tabular-nums'] },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    statusText: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary, fontVariant: ['tabular-nums'] },
    dot: { width: 6, height: 6, borderRadius: 3 },
    empty: { fontSize: FS.caption, fontStyle: 'italic', color: colors.textTertiary },
    leadSmall: { fontSize: FS.caption, fontWeight: '800', fontVariant: ['tabular-nums'] },
    legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
    center: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs },
    barTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
    barFill: { height: '100%', backgroundColor: colors.successFill },
    lead: { fontSize: FS.caption, fontWeight: '800', minWidth: 44, textAlign: 'right', fontVariant: ['tabular-nums'] },
  });
}
