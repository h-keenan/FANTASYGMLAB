import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';

import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import PlayerName from './PlayerName';
import { PlayerTap } from './PlayerOpenContext';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { DropPlayer, DropSuggestion, DroppablePlayers, NeedsModel, RosterOverflow } from '../lib/api';
import {
  dropActionLabel,
  overflowHeadline,
  lineupEffectText,
  needTierLabel,
  upgradeText,
  valueEffectText,
  weakestSlotText,
} from '../lib/dropsPresentation';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { Collapse } from './Presence';
import Delta from './Delta';
import { dropPointsPerWeek, startShareLabel } from '../lib/computedSurface';

/**
 * Suggested drops (modules/drop_candidates.py). Mirrors web-next's
 * components/SuggestedDrop.tsx: every value shown is server-computed (the drop,
 * why, the net effect on lineup points and value, alternatives); nothing is
 * ranked or filtered here.
 */

function DropPlayerLine({
  player,
  lead,
  maxReasons = 3,
  swap = false,
  skipReasons,
}: {
  player: DropPlayer;
  lead?: string;
  maxReasons?: number;
  /** The effect is for the whole swap (add minus drop), so say so. */
  swap?: boolean;
  /** Reasons already shown on the main pick, so alternatives don't repeat them. */
  skipReasons?: string[];
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const effectText = [lineupEffectText(player.effect), valueEffectText(player.effect)].filter(Boolean).join(' · ');
  const effect = swap && effectText ? `Whole swap: ${effectText}` : effectText;
  const reasons = player.reasons.filter((reason) => !skipReasons?.includes(reason));
  const pills = effectPills(player.effect, colors);
  const meta = [player.team, player.age ? String(Math.round(player.age)) : ''].filter(Boolean).join(' · ');
  return (
    <View style={styles.playerLine}>
      <View style={styles.nameRow}>
        <PlayerTap player={{ id: player.player_id, name: player.name, position: player.position, team: player.team }} style={{ flexShrink: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
            <PlayerAvatar playerId={player.player_id} name={player.name} position={player.position} team={player.team} size={32} />
            {lead ? <AppText style={styles.playerName}>{lead}</AppText> : null}
            <PlayerName name={player.name} style={[styles.playerName, { flexShrink: 1 }]} />
          </View>
        </PlayerTap>
        <PositionBadge position={player.position} />
        {meta ? <AppText style={styles.meta}>{meta}</AppText> : null}
      </View>
      {reasons.slice(0, maxReasons).map((reason) => (
        <AppText key={reason} style={styles.reason}>
          {`• ${reason}`}
        </AppText>
      ))}
      <View style={styles.pillRow} accessibilityLabel={effect}>
        {swap ? <AppText style={styles.kicker}>WHOLE SWAP</AppText> : null}
        {pills.map((pill) => (
          <ToneBadge key={pill.label} label={pill.label} color={pill.color} />
        ))}
      </View>
    </View>
  );
}

function effectPills(effect: DropPlayer['effect'], colors: ThemeColors): { label: string; color: string }[] {
  const pills: { label: string; color: string }[] = [];
  const pts = effect.lineup_points_ros;
  if (Math.abs(pts) < 0.5) pills.push({ label: 'No lineup change', color: colors.textTertiary });
  else
    pills.push({
      label: `${pts > 0 ? '+' : '-'}${Math.abs(Math.round(pts))} pts / ${effect.weeks} wks`,
      color: pts > 0 ? colors.success : colors.danger,
    });
  const value = valueEffectText(effect);
  if (value) pills.push({ label: value, color: effect.value_delta > 0 ? colors.success : colors.danger });
  return pills;
}

type ReasonIcon = keyof typeof Ionicons.glyphMap;
function reasonIcon(reason: string): ReasonIcon {
  const r = reason.toLowerCase();
  if (/injur|\bir\b|out for|suspend/.test(r)) return 'medkit-outline';
  if (/never start|bench|backup|depth|rotation|string|roster|snap|usage|role/.test(r)) return 'list-outline';
  if (/\bage\b|\bold\b|years?|decline|aging/.test(r)) return 'time-outline';
  return 'information-circle-outline';
}

function SwapTile({ side, player, name, playerId, position, team }: { side: 'add' | 'drop'; player?: DropPlayer; name: string; playerId: string; position: string; team?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const color = side === 'add' ? colors.success : colors.danger;
  const label = side === 'add' ? 'ADD' : player?.action === 'move_to_ir' ? 'TO IR' : 'DROP';
  return (
    <View style={[styles.tile, { borderColor: `${color}8C`, backgroundColor: `${color}14` }]} testID={`swap-${side}`}>
      <ToneBadge label={label} color={color} size="xs" />
      <PlayerTap player={{ id: playerId, name, position, team }}>
        <View style={{ alignItems: 'center', gap: spacing.xs }}>
          <PlayerAvatar playerId={playerId} name={name} position={position} team={team} size={44} />
          <PlayerName name={name} style={[styles.playerName, { textAlign: 'center' }]} />
        </View>
      </PlayerTap>
      <View style={styles.pillRow}>
        <PositionBadge position={position} />
        {team ? <AppText style={styles.meta}>{`${team}${player?.age ? ` · ${Math.round(player.age)}` : ''}`}</AppText> : null}
      </View>
    </View>
  );
}

/** ADD tile, arrow, DROP tile; effect pills; two icon reason chips; alternative cuts as avatar chips that swap the selection. */
function SwapBody({ suggestion, drop, alternatives, hideTiles = false }: { suggestion: DropSuggestion; drop: DropPlayer; alternatives: DropPlayer[]; hideTiles?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showWhy, setShowWhy] = useState(false);
  const pool = [drop, ...alternatives];
  const selected = pool.find((p) => p.player_id === selectedId) ?? drop;
  const others = pool.filter((p) => p.player_id !== selected.player_id);
  const effectSentence = [lineupEffectText(selected.effect), valueEffectText(selected.effect)].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText
        accessibilityLabel={`Add ${suggestion.add.name}, ${selected.action === 'move_to_ir' ? 'move' : 'drop'} ${selected.name}${selected.action === 'move_to_ir' ? ' to IR' : ''}`}
        style={{ height: 0, opacity: 0 }}
      >
        {' '}
      </AppText>
      {hideTiles ? null : (
      <View style={styles.swapRow}>
        <SwapTile side="add" name={suggestion.add.name} playerId={suggestion.add.player_id} position={suggestion.add.position} />
        <Ionicons name="swap-horizontal" size={22} color={colors.textTertiary} />
        <SwapTile side="drop" player={selected} name={selected.name} playerId={selected.player_id} position={selected.position} team={selected.team} />
      </View>
      )}
      <View style={styles.pillRow} testID="swap-effect" accessibilityLabel={`Whole swap: ${effectSentence}`}>
        <AppText style={styles.kicker}>SWAP</AppText>
        {effectPills(selected.effect, colors).map((pill) => (
          <ToneBadge key={pill.label} label={pill.label} color={pill.color} />
        ))}
        <Delta value={dropPointsPerWeek(selected.effect)} decimals={1} suffix=" pts/wk" epsilon={0.05} size={FS.caption} testID="swap-per-week" />
        {startShareLabel(selected.start_share) ? (
          <AppText style={styles.meta} testID="swap-start-share">
            {startShareLabel(selected.start_share)}
          </AppText>
        ) : null}
      </View>
      {selected.reasons.length > 0 ? (
        <View style={styles.pillRow} testID="swap-reasons">
          {selected.reasons.slice(0, 2).map((reason) => (
            <View key={reason} style={styles.reasonChip}>
              <Ionicons name={reasonIcon(reason)} size={12} color={colors.textSecondary} />
              <AppText style={styles.reasonChipText} numberOfLines={1}>
                {reason}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      <PressableScale onPress={() => setShowWhy((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showWhy }} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText style={[styles.meta, { color: colors.accent, fontWeight: '700' }]}>{showWhy ? 'Hide details' : 'Why this cut'}</AppText>
      </PressableScale>
      <Collapse open={showWhy}>
        <DropPlayerLine player={selected} lead={selected === drop ? 'Best cut:' : 'Drop'} swap maxReasons={6} />
      </Collapse>
      {others.length > 0 ? (
        <View style={styles.alts} testID="swap-alternatives">
          <AppText style={styles.kicker}>OR CUT INSTEAD</AppText>
          <View style={styles.pillRow}>
            {others.map((alt) => (
              <PressableScale
                key={alt.player_id}
                style={styles.altChip}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => setSelectedId(alt.player_id === drop.player_id ? null : alt.player_id)}
                accessibilityRole="button"
                accessibilityLabel={`Cut ${alt.name} instead`}
              >
                <PlayerAvatar playerId={alt.player_id} name={alt.name} position={alt.position} size={28} />
                <PlayerName name={alt.name} style={[styles.meta, { color: colors.textPrimary, fontWeight: '700', maxWidth: 110 }]} />
                <PositionBadge position={alt.position} />
              </PressableScale>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function useBadge(suggestion: DropSuggestion) {
  const { colors } = useThemeMode();
  const { drop } = suggestion;
  return drop != null
    ? { label: dropActionLabel(drop), color: colors.danger }
    : suggestion.no_good_drop
      ? { label: 'No good drop', color: colors.warning }
      : suggestion.drop_required === false
        ? { label: 'Spot open', color: colors.success }
        : { label: 'Roster', color: colors.textTertiary };
}

/** List rows: one line (badge + full player name), details one tap away. The top target shows the full block. */
function CompactSuggestedDrop({ suggestion }: { suggestion: DropSuggestion }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const badge = useBadge(suggestion);
  const { drop, alternatives } = suggestion;
  const label = drop ? drop.name : suggestion.drop_required === false ? 'No drop needed' : '';
  return (
    <View testID="suggested-drop-compact" style={styles.compactWrap}>
      <PressableScale
        style={styles.compactRow}
        hitSlop={{ top: 4, bottom: 4 }}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${badge.label} ${label}`}
      >
        <View style={[styles.badge, { borderColor: `${badge.color}70`, backgroundColor: `${badge.color}1A` }]}>
          <AppText style={[styles.badgeText, { color: badge.color }]}>{badge.label}</AppText>
        </View>
        {drop ? <PlayerAvatar playerId={drop.player_id} name={drop.name} position={drop.position} size={24} /> : null}
        {drop ? (
          <PlayerName name={label} style={[styles.playerName, { flex: 1 }]} />
        ) : (
          <AppText style={[styles.playerName, { flex: 1 }]}>{label}</AppText>
        )}
        {drop ? <PositionBadge position={drop.position} /> : null}
        <AppText style={[styles.meta, { color: colors.accent, fontWeight: '700' }]}>{open ? 'Hide' : 'Why'}</AppText>
      </PressableScale>
      <Collapse open={open}>
        <View style={styles.compactDetails} testID="suggested-drop-details">
          {drop ? (
            <SwapBody suggestion={suggestion} drop={drop} alternatives={alternatives} />
          ) : (
            <>
              <AppText style={styles.body}>{suggestion.why}</AppText>
              {suggestion.no_good_drop && suggestion.cheapest ? <DropPlayerLine player={suggestion.cheapest} lead="Cheapest cut:" /> : null}
            </>
          )}
        </View>
      </Collapse>
    </View>
  );
}

/**
 * One group-level "Drop candidate" for a list whose rows all name the same cut (lib/waiverGroups sharedDropCandidate).
 * One line, the why one tap away; rows with a different cut keep their own note. Mirrors web SharedDropNote.
 */
export function SharedDropNote({ drop, count }: { drop: DropPlayer; count: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  return (
    <View testID="shared-drop-note" style={{ gap: spacing.xs }}>
      <PressableScale
        style={styles.compactRow}
        hitSlop={{ top: 4, bottom: 4 }}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Drop candidate ${drop.name}, for ${count} adds below`}
      >
        <View style={[styles.badge, { borderColor: `${colors.danger}70`, backgroundColor: `${colors.danger}1A` }]}>
          <AppText style={[styles.badgeText, { color: colors.danger }]}>Drop</AppText>
        </View>
        <PlayerAvatar playerId={drop.player_id} name={drop.name} position={drop.position} size={24} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <PlayerName name={drop.name} style={styles.playerName} />
          <AppText style={styles.meta}>{`${drop.position} · for ${count} adds below`}</AppText>
        </View>
        <AppText style={[styles.meta, { color: colors.accent, fontWeight: '700' }]}>{open ? 'Hide' : 'Why'}</AppText>
      </PressableScale>
      <Collapse open={open}>
        <View style={styles.compactDetails} testID="shared-drop-details">
          <DropPlayerLine player={drop} maxReasons={6} />
        </View>
      </Collapse>
    </View>
  );
}

/**
 * ADD -> DROP at a glance: the add's avatar, an arrow, the cut's own small avatar and short name, in one line. Row-level picture
 * of a roster move (Waivers rows, Today's top add); the effect, why and alternative cuts sit one tap away in the row's
 * expansion (SuggestedDrop `bare`). Drop reads amber, never red. Web twin: AddDropPair in components/SuggestedDrop.tsx.
 */
export function AddDropPair({
  add,
  drop,
  noDropText,
  showAdd = true,
}: {
  add: { player_id: string; name: string; position: string };
  drop: { player_id: string; name: string; position: string; team?: string | null; action?: string } | null;
  noDropText?: string | null;
  /** False when the add's own avatar already sits just above (a list row's identity). */
  showAdd?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.pairRow} testID="add-drop-pair">
      {showAdd ? <PlayerAvatar playerId={add.player_id} name={add.name} position={add.position} size={24} /> : null}
      <Icon name="arrow-right" size="sm" color={colors.textTertiary} />
      {drop ? (
        <PlayerTap player={{ id: drop.player_id, name: drop.name, position: drop.position, team: drop.team ?? undefined }}>
          <View style={styles.pairRow}>
            <PlayerAvatar playerId={drop.player_id} name={drop.name} position={drop.position} size={24} />
            <AppText style={[styles.meta, { color: colors.warning, fontWeight: '700' }]}>{drop.action === 'move_to_ir' ? 'To IR' : 'Drop'}</AppText>
            <PlayerName name={drop.name} style={[styles.meta, { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 }]} />
          </View>
        </PlayerTap>
      ) : noDropText ? (
        <AppText style={styles.meta}>{noDropText}</AppText>
      ) : null}
    </View>
  );
}

/** The pair for a suggestion (the add's avatar optional). */
export function SuggestedDropPair({ suggestion, showAdd = true }: { suggestion: DropSuggestion; showAdd?: boolean }) {
  const noDropText = suggestion.drop ? null : suggestion.drop_required === false ? 'Spot open, no drop' : suggestion.no_good_drop ? 'No good drop' : null;
  return <AddDropPair add={suggestion.add} drop={suggestion.drop} noDropText={noDropText} showAdd={showAdd} />;
}

export function SuggestedDrop({ suggestion, compact = false, bare = false }: { suggestion: DropSuggestion; compact?: boolean; /** Details only: the pair above shows the add and the cut, so no tiles, no box, no second collapse. */ bare?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const badge = useBadge(suggestion);
  if (compact) return <CompactSuggestedDrop suggestion={suggestion} />;
  const { drop, alternatives } = suggestion;
  if (bare) {
    return (
      <View style={{ gap: spacing.xs }} testID="suggested-drop-bare">
        {drop ? (
          <SwapBody suggestion={suggestion} drop={drop} alternatives={alternatives} hideTiles />
        ) : (
          <>
            <AppText style={styles.body}>{suggestion.why}</AppText>
            {suggestion.no_good_drop && suggestion.cheapest ? <DropPlayerLine player={suggestion.cheapest} lead="Cheapest cut:" /> : null}
          </>
        )}
      </View>
    );
  }
  return (
    <View style={styles.box} testID="suggested-drop">
      <View style={styles.headRow}>
        <AppText style={styles.kicker}>ROSTER MOVE</AppText>
        <View style={[styles.badge, { borderColor: `${badge.color}70`, backgroundColor: `${badge.color}1A` }]}>
          <AppText style={[styles.badgeText, { color: badge.color }]}>{badge.label}</AppText>
        </View>
      </View>
      {drop ? (
        <SwapBody suggestion={suggestion} drop={drop} alternatives={alternatives} />
      ) : (
        <>
          <AppText style={styles.body}>{suggestion.why}</AppText>
          {suggestion.no_good_drop && suggestion.cheapest ? (
            <DropPlayerLine player={suggestion.cheapest} lead="Cheapest cut:" />
          ) : null}
        </>
      )}
    </View>
  );
}

/** Body of the "Players you could drop" InfoMark (the module title lives with the caller, which attaches it). */
export const DROP_RULES_NOTE =
  'Lowest cost to your team first: players who never start, cost your lineup nothing if cut and have little value. Never suggested: starters, high-value assets, depth you need for byes and injuries, young upside for your team direction, hot players, and anyone you marked untouchable.';

export function DroppablePlayersSection({ data }: { data: DroppablePlayers | null | undefined }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!data) return null;
  return (
    <View testID="droppable-players">
      {data.players.length === 0 ? (
        <AppText style={styles.body}>
          {`Nobody on your roster is a free cut right now${
            data.protected_count > 0 ? ` (${data.protected_count} players are starters, high-value, needed depth or upside)` : ''
          }. If you add someone, their roster move shows the cheapest cut, or says there is no good one.`}
        </AppText>
      ) : (
        <View style={styles.listBox}>
          {data.players.map((player) => (
            <View key={player.player_id} style={{ gap: 2 }}>
              <DropPlayerLine player={player} lead={player.action === 'move_to_ir' ? 'Move to IR:' : undefined} />
              {player.named_for && player.named_for.length > 0 ? (
                <AppText style={[styles.meta, { color: colors.accent, fontWeight: '700' }]}>
                  {`The cut when you add ${player.named_for.slice(0, 3).join(', ')}${
                    player.named_for.length > 3 ? ` +${player.named_for.length - 3}` : ''
                  }`}
                </AppText>
              ) : null}
            </View>
          ))}
          {data.locked_count > 0 ? <AppText style={styles.lock}>{`+${data.locked_count} more with Pro`}</AppText> : null}
        </View>
      )}
    </View>
  );
}

/** "Roster full: you'd have to drop N" for a trade that overfills the roster (Analyzer verdict and Hub/Finder cards). */
export function RosterOverflowNote({ overflow, compact = false }: { overflow: RosterOverflow; compact?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const effect = overflow.effect ? [lineupEffectText(overflow.effect), valueEffectText(overflow.effect)].filter(Boolean).join(' · ') : '';
  return (
    <View style={[styles.box, { borderColor: colors.warning }]} testID="roster-overflow">
      <View style={styles.headRow}>
        <AppText style={[styles.kicker, { color: colors.warning }]}>ROSTER FULL</AppText>
        <View style={[styles.badge, { borderColor: `${colors.warning}70`, backgroundColor: `${colors.warning}1A` }]}>
          <AppText style={[styles.badgeText, { color: colors.warning }]}>{`${overflow.active_after}/${overflow.active_limit}`}</AppText>
        </View>
      </View>
      <AppText style={styles.headline}>{overflowHeadline(overflow)}</AppText>
      {overflow.unavailable
        ? null
        : overflow.drops.map((drop) => <DropPlayerLine key={drop.player_id} player={drop} maxReasons={compact ? 1 : 2} />)}
      {!overflow.unavailable && effect ? <AppText style={styles.effect}>{`Cost of the cuts, already in this result: ${effect}`}</AppText> : null}
    </View>
  );
}

/** The numbers behind the Team need stat, per position (opens from the info note). */
export function needsBreakdownText(needs: NeedsModel): string {
  const lines = needs.positions.map(
    (p) =>
      `${p.position} (${needTierLabel(p.tier)}): weakest slot ${weakestSlotText(p)}; best free agent: ${upgradeText(p)}; depth ${p.healthy_count}/${p.required_depth}.${
        p.reasons.length ? ` ${p.reasons.join('; ')}.` : ''
      }`,
  );
  return `${lines.join('\n\n')}\n\nRanks compare each starter slot with the same slot on every team, using expected lineup points. The free agent figure is the lineup points per week the best available player would add. Depth is healthy players vs starters plus one bye/injury cover.`;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    compactWrap: { marginTop: spacing.xs, gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    compactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 36 },
    compactDetails: { gap: spacing.xs, paddingLeft: spacing.xs },
    box: {
      marginTop: spacing.sm,
      padding: spacing.sm,
      gap: spacing.xs,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.6, color: colors.textTertiary },
    badge: { borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.sm, paddingVertical: 2 },
    badgeText: { fontSize: FS.caption, fontWeight: '700' },
    headline: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    body: { fontSize: FS.label, lineHeight: 19, color: colors.textSecondary },
    playerLine: { gap: 4 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
    pillRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
    pairRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1 },
    swapRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    tile: { flex: 1, alignItems: 'center', gap: 4, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
    reasonChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: colors.accentSoft,
    },
    reasonChipText: { flexShrink: 1, fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
    altChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingRight: spacing.sm,
      paddingLeft: 2,
      paddingVertical: 2,
      minHeight: 36,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    playerName: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    reason: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary, paddingLeft: spacing.sm },
    effect: { fontSize: FS.caption, color: colors.textTertiary },
    alts: { gap: spacing.xs, paddingTop: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    listBox: { gap: spacing.md, padding: spacing.md, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    lock: { fontSize: FS.label, fontWeight: '700', color: colors.premium },
  });
}
