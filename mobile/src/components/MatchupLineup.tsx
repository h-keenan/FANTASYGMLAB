import ProgressiveRows from './ProgressiveRows';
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
import VersusRow, { type VersusSide } from './VersusRow';
import { useThemeMode } from '../context/ThemeModeContext';
import { changedPlayerIds, slotTotals, sortSlots, type SlotComparison, type SlotSortMode } from '../lib/lineupSlots';
import { freshnessLabel } from '../lib/liveScores';
import { formatSigned, type LineupPlayer } from '../lib/matchupPresentation';
import { headlinePoints, playerCardAriaLabel, playerGameStatusLine, playerStatusChips, trendVsProjection, type ChipTone } from '../lib/playerCard';
import { marginNowLabel } from '../lib/matchupModules';
import { VERSUS_AVATAR, VERSUS_ROW_MIN_HEIGHT, marksOnScreen, versusLead, type VersusLead } from '../lib/versusRow';
import { radii, spacing, type ThemeColors, FS } from '../theme';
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

export function ComparisonHeader({
  slots,
  ageSeconds,
  live,
  sort,
  onSort,
}: {
  slots: SlotComparison[];
  ageSeconds?: number | null;
  live: boolean;
  sort: SlotSortMode;
  onSort: (mode: SlotSortMode) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const totals = slotTotals(slots);
  const showFinal = slots.some((slot) => slot.remaining >= 1);
  const leads = slots.filter((slot) => slot.leader === 'mine').length;
  const trails = slots.filter((slot) => slot.leader === 'opponent').length;
  const hasDeciding = slots.some((slot) => slot.decides);
  // The score card above already shows both scores and the win chance, so what is left is ONE quiet line: the margin on these
  // lineups, the projected finals while games are still to play, the slot count and how fresh the data is.
  const facts = [
    marginNowLabel(totals.marginNow, formatSigned(totals.marginNow)),
    showFinal ? `Proj final ${totals.mineFinal.toFixed(1)} to ${totals.opponentFinal.toFixed(1)}` : null,
    `You lead ${leads} slot${leads === 1 ? '' : 's'}, trail ${trails}`,
  ].filter(Boolean) as string[];
  return (
    <View style={{ gap: spacing.sm }} testID="comparison-header">
      <AppText style={styles.facts} accessibilityLiveRegion="polite" announce={false} testID="header-facts">
        {facts.join(' · ')}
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

/** One side of a row as the shared VersusRow draws it: face, score, name, one small line. */
function versusSideOf({
  cell,
  mirror,
  lead,
  pulseKey,
  onPress,
  onOpenPlayer,
  colors,
  styles,
}: {
  cell: SlotComparison['mine'];
  mirror: boolean;
  lead: VersusLead;
  pulseKey: number;
  onPress?: () => void;
  /** Set while the row's own tap is the swap: the photo and the name still open the Player Quick View. */
  onOpenPlayer?: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}): VersusSide | null {
  if (cell.kind === 'none') return null;
  if (cell.kind === 'empty') {
    // With a handler the empty slot is a real button that opens the same options sheet as a filled one.
    return {
      avatar: null,
      score: null,
      lead,
      name: null,
      empty: onPress ? (
        <PressableScale style={styles.emptyButton} onPress={onPress} accessibilityRole="button" accessibilityLabel="Fill this slot" testID="lineup-empty-slot">
          <AppText style={[styles.empty, { color: colors.accent }]}>Empty, tap to fill</AppText>
        </PressableScale>
      ) : (
        <AppText style={styles.empty}>Empty slot</AppText>
      ),
    };
  }
  const card = cell.card;
  const head = headlinePoints(card);
  const trend = trendVsProjection(card);
  const gameLine = playerGameStatusLine(card);
  const chips = playerStatusChips(card);
  const primary = chips[0];
  const flag = chips.find((chip) => chip.kind === 'questionable' || chip.kind === 'doubtful');
  const identityZone = (node: React.ReactNode) =>
    onOpenPlayer ? (
      <PressableScale onPress={onOpenPlayer} accessibilityRole="button" accessibilityLabel={`Open ${card.name}`}>
        {node}
      </PressableScale>
    ) : (
      node
    );
  // verdict-color-ok: live-scoring projected-final move, not a usage state; below projection stays muted, never red
  const trendColor = trend && trend.dir === 'up' ? colors.successText : colors.textTertiary;
  // Live or final: the real points are the big number and the projection moves to the small line.
  const proj = head.kind === 'pts' ? (card.projectedFinal ?? card.projection) : null;
  const small =
    primary || flag || gameLine || proj != null ? (
      <>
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
        {gameLine ? <AppText style={styles.statusText} testID="compact-game-line">{gameLine}</AppText> : null}
        {proj != null ? (
          <View style={styles.statusRow} testID="compact-proj-final">
            {trend && (trend.dir === 'up' || trend.dir === 'down') ? <Icon name={trend.dir === 'up' ? 'trend-up' : 'trend-down'} size="sm" color={trendColor} /> : null}
            <AppText style={[styles.statusText, { color: trendColor }]}>{`proj ${proj.toFixed(1)}`}</AppText>
          </View>
        ) : null}
      </>
    ) : null;
  const score = head.value != null ? head.value.toFixed(1) : card.bye || card.out ? '0.0' : '-';
  return {
    avatar: identityZone(<PlayerAvatar playerId={card.playerId} tier={card.tier} size={VERSUS_AVATAR} name={card.name} position={card.position} team={card.team} />),
    score,
    lead,
    name: identityZone(<PlayerName name={card.name} style={[styles.sideName, mirror && { textAlign: 'right' }]} />),
    small,
    wrap: (content) => (
      <PressableScale onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={playerCardAriaLabel(card)}>
        {pulseKey > 0 ? <PulseRing pulseKey={pulseKey} /> : null}
        {content}
      </PressableScale>
    ),
  };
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

/** One player-by-player row of the lineup comparison: the shared VersusRow, opening to the two full player cards. */
export function SlotRow({
  slot,
  pulses,
  onPressPlayer,
  onEditMine,
  open,
  onToggle,
  first = false,
}: {
  slot: SlotComparison;
  pulses: Map<string, number>;
  onPressPlayer: (player: LineupPlayer) => void;
  onEditMine?: () => void;
  open: boolean;
  onToggle: () => void;
  first?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pulse = (cell: SlotComparison['mine']) => (cell.kind === 'player' && cell.card.playerId ? (pulses.get(cell.card.playerId) ?? 0) : 0);
  return (
    <VersusRow
      first={first}
      close={slot.decides}
      open={open}
      onToggle={onToggle}
      centerLabel={`${slot.label} details`}
      position={<PositionBadge position={slot.slot} label={slot.label} />}
      mine={versusSideOf({
        cell: slot.mine,
        mirror: false,
        lead: versusLead(slot.leader, 'mine'),
        pulseKey: pulse(slot.mine),
        onPress: onEditMine ?? (slot.mine.kind === 'player' ? () => onPressPlayer((slot.mine as { source: LineupPlayer }).source) : undefined),
        onOpenPlayer: onEditMine && slot.mine.kind === 'player' ? () => onPressPlayer((slot.mine as { source: LineupPlayer }).source) : undefined,
        colors,
        styles,
      })}
      theirs={versusSideOf({
        cell: slot.opponent,
        mirror: true,
        lead: versusLead(slot.leader, 'opponent'),
        pulseKey: pulse(slot.opponent),
        onPress: slot.opponent.kind === 'player' ? () => onPressPlayer((slot.opponent as { source: LineupPlayer }).source) : undefined,
        colors,
        styles,
      })}
      expanded={
        <>
          {([['mine', slot.mine], ['opponent', slot.opponent]] as const).map(([side, cell]) =>
            cell.kind === 'player' ? (
              <View key={side} style={{ gap: spacing.xs }}>
                <PlayerCard variant="matchup" model={cell.card} emphasis={versusLead(slot.leader, side)} sideTag={side === 'mine' ? 'you' : 'opp'} onPress={() => onPressPlayer(cell.source)} />
                <WeatherNoteLine note={sourceWeatherNote(cell.source)} />
              </View>
            ) : null,
          )}
        </>
      }
    />
  );
}

/** The legend lists only the marks that are on screen: a status glyph per kind in use, "Close" when a row carries it, and how to open a row. */
function Legend({ slots }: { slots: SlotComparison[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const kinds = slots.flatMap((slot) => [slot.mine, slot.opponent].map((cell) => (cell.kind === 'player' ? playerStatusChips(cell.card)[0]?.kind : null)));
  const marks = marksOnScreen(kinds);
  const looks: Record<string, [string, string]> = {
    live: ['Live', colors.successText],
    upcoming: ['Upcoming', colors.accent],
    final: ['Final', colors.textTertiary],
    bye: ['Bye', colors.warning],
    out: ['Out', colors.danger],
  };
  const close = slots.some((slot) => slot.decides);
  return (
    <View style={styles.legend} testID="slot-legend">
      {marks.map((kind) => (
        <View key={kind} style={styles.statusRow}>
          {STATUS_ICON[kind] ? <Icon name={STATUS_ICON[kind]} size="sm" color={looks[kind][1]} /> : <AppText style={[styles.statusText, { color: looks[kind][1] }]}>–</AppText>}
          <AppText style={styles.statusText}>{looks[kind][0]}</AppText>
        </View>
      ))}
      {close ? (
        <AppText style={styles.statusText}>
          <AppText style={[styles.statusText, { color: colors.warning }]}>Close</AppText> decides it
        </AppText>
      ) : null}
      <AppText style={styles.statusText}>Tap the middle to expand</AppText>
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
      <Legend slots={slots} />
      <ProgressiveRows
        items={ordered}
        initial={6}
        step={6}
        rowHeight={VERSUS_ROW_MIN_HEIGHT}
        renderItem={(slot, index) => (
          <SlotRow
            key={slot.key}
            slot={slot}
            first={index === 0}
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
    emptyButton: { minHeight: 44, justifyContent: 'center' },
    facts: { fontSize: FS.bodySm, color: colors.textTertiary },
    sideName: { fontSize: FS.label, color: colors.textSecondary, alignSelf: 'stretch' },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    statusText: { fontSize: FS.caption, color: colors.textTertiary, fontVariant: ['tabular-nums'] },
    empty: { fontSize: FS.caption, fontStyle: 'italic', color: colors.textTertiary },
    legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  });
}
