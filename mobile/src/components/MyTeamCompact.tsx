import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import { Collapse } from './Presence';
import { SurfaceChipRow } from './SurfaceChips';
import { needsHeadlineChip, needsRoom, type NeedsModelLike } from '../lib/dataSurface';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PositionBadge from './PositionBadge';
import PressableScale from './PressableScale';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { FacePlayer, GroupSummary, RankBar, StrengthTile, TileTone } from '../lib/myTeamCompact';
import { ROOM_STRENGTH_COPY, type RoomBar } from '../lib/myTeamRooms';
import GlassCard from './GlassCard';
import { positionBarColor, positionColor, radii, spacing, type ThemeColors, FS } from '../theme';

const toneColor = (tone: TileTone, colors: ThemeColors): string => (tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : colors.accent);

function ref(p: FacePlayer) {
  return { id: p.player_id, name: p.name ?? 'Player', position: p.position, team: p.team ?? null, tier: p.tier ?? null };
}

/** Overlapping real player photos (shared avatar slot, dense tier) with a "+N" overflow count. Twin of web FaceStack. */
export function FaceStack({ players, extra = 0 }: { players: readonly FacePlayer[]; extra?: number }) {
  const { colors } = useThemeMode();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} testID="face-stack">
      {players.map((p, i) => (
        <View key={p.player_id} style={{ marginLeft: i === 0 ? 0 : -8 }}>
          <PlayerAvatarSlot player={ref(p)} tier="dense" nonInteractive="face stack sits inside a row that opens the group" />
        </View>
      ))}
      {extra > 0 ? (
        <AppText style={{ marginLeft: spacing.xs, fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary }}>{`+${extra}`}</AppText>
      ) : null}
    </View>
  );
}

/** Rank bars: This season, Starters, Bench, one thin bar each. Twin of web RankBarsModule. */
export function RankBarsModule({ bars, footer }: { bars: (RankBar & { onPress?: () => void })[]; footer?: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <CompactModule id="team.rank-bars" title="Rank bars" icon="stats" testID="rank-bars" parts={bars.map((b) => ({ key: b.key, text: `${b.label} ${b.value}` }))}>
      <View style={{ gap: spacing.sm }}>
        {bars.map((b) => {
          const row = (
            <>
              <AppText style={styles.barLabel}>{b.label}</AppText>
              <View style={styles.barTrack} accessible accessibilityRole="image" accessibilityLabel={`${b.label} ${b.value}`}>
                <View style={[styles.barFill, { width: `${Math.round((b.fill ?? 0) * 100)}%` }]} />
              </View>
              <AppText style={styles.barValue}>{b.value}</AppText>
            </>
          );
          return b.onPress ? (
            <PressableScale key={b.key} style={styles.barRow} onPress={b.onPress} accessibilityRole="link" accessibilityLabel={`${b.label} ${b.value}`} testID={`rank-bar-${b.key}`}>
              {row}
            </PressableScale>
          ) : (
            <View key={b.key} style={styles.barRow} testID={`rank-bar-${b.key}`}>
              {row}
            </View>
          );
        })}
        {footer}
      </View>
    </CompactModule>
  );
}

/** ONE row of four tiles replaces Position Rooms and Team Analysis; a tap opens that room's detail. Twin of web PositionStrength. */
export function PositionStrength({
  tiles,
  need,
  primary,
  onOpenPlayer,
  notes,
  needsModel,
}: {
  tiles: StrengthTile[];
  need: string | null;
  primary: { label: string; onPress: () => void } | null;
  onOpenPlayer: (p: FacePlayer) => void;
  notes?: ReactNode;
  /** The numbers behind each room (slot ranks, depth, aging, future gap): opens under the tile, and can headline "No glaring needs". */
  needsModel?: NeedsModelLike | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const narrow = useWindowDimensions().width < 360;
  const [open, setOpen] = useState<string | null>(null);
  const active = tiles.find((t) => t.position === open) ?? null;
  const activeRoom = active ? needsRoom(needsModel, active.position) : null;
  // The biggest need lives in the hero only; this card keeps just the good news ("No glaring needs").
  const rawHeadline = need ? null : needsHeadlineChip(needsModel);
  const headline = rawHeadline && rawHeadline.tone === 'success' ? rawHeadline : null;
  return (
    <View style={styles.card} testID="position-strength">
      <View style={styles.headRow}>
        <AppText style={styles.headTitle}>Position strength</AppText>
        {notes}
        <View style={{ flex: 1 }} />
        {need ? (
          <AppText style={styles.muted} testID="biggest-need">
            {'Biggest need: '}
            <AppText style={{ fontWeight: '800', color: colors.warning }}>{need}</AppText>
          </AppText>
        ) : headline ? (
          <AppText style={[styles.muted, { fontWeight: '700', color: headline.tone === 'success' ? colors.success : colors.warning }]} testID="needs-headline">
            {headline.label}
          </AppText>
        ) : null}
      </View>
      <View style={[styles.tileRow, narrow ? { flexWrap: 'wrap' } : null]}>
        {tiles.map((tile) => {
          const color = toneColor(tile.tone, colors);
          const isOpen = open === tile.position;
          return (
            <PressableScale
              key={tile.position}
              style={[styles.tile, narrow ? { flexBasis: '45%' } : null, isOpen && { borderColor: color }]}
              onPress={() => setOpen(isOpen ? null : tile.position)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${tile.position} ${tile.status}. ${isOpen ? 'Hide' : 'Show'} room details`}
              testID={`strength-tile-${tile.position}`}
            >
              <PositionBadge position={tile.position} />
              <View style={styles.meter} accessible accessibilityRole="image" accessibilityLabel={`${tile.position} room strength ${tile.level} of 4`}>
                {[1, 2, 3, 4].map((i) => (
                  <View key={i} style={[styles.meterSegment, { backgroundColor: i <= tile.level ? color : colors.border }]} />
                ))}
              </View>
              <FaceStack players={tile.faces} extra={tile.extra} />
              <ToneBadge label={tile.status} color={color} size="xs" />
            </PressableScale>
          );
        })}
      </View>
      <Collapse open={active !== null}>
        {active ? (
          <View style={{ gap: spacing.sm }} testID="room-detail">
            <AppText style={styles.body}>{active.body}</AppText>
            {activeRoom ? (
              <View style={{ gap: spacing.xs }} testID="room-needs">
                <SurfaceChipRow chips={activeRoom.chips} max={4} />
                {activeRoom.slotLine ? (
                  <AppText style={styles.muted} testID="room-slot-ranks">
                    {activeRoom.slotLine}
                  </AppText>
                ) : null}
              </View>
            ) : null}
            <View style={styles.faceChips}>
              {active.faces.map((p) => (
                <PressableScale key={p.player_id} style={styles.faceChip} onPress={() => onOpenPlayer(p)} accessibilityRole="button" accessibilityLabel={`Open ${p.name ?? 'player'}`}>
                  <PlayerAvatarSlot player={ref(p)} tier="dense" nonInteractive="the chip opens the player" />
                  <AppText style={styles.faceChipText}>{p.name}</AppText>
                </PressableScale>
              ))}
            </View>
          </View>
        ) : null}
      </Collapse>
      {primary ? <Button label={primary.label} size="sm" variant="secondary" onPress={primary.onPress} /> : null}
    </View>
  );
}

/**
 * Room strength: one bar per room, the depth of the room (lib/myTeamRooms.ts), in the room's position colour, with an optional
 * league-median tick and at most two amber callouts. The fills grow in with the shared Collapse-free width tween via Presence
 * "appear"; under Reduce Motion they simply show. Twin of web RoomStrength.
 */
export function RoomStrength({ bars }: { bars: RoomBar[] }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (bars.length === 0) return null;
  const anyMedian = bars.some((b) => b.median !== null);
  return (
    <GlassCard padding="md" style={styles.roomCard} testID="room-strength">
      <View style={styles.roomHead}>
        <AppText style={styles.roomTitle}>{ROOM_STRENGTH_COPY.title}</AppText>
        <AppText style={styles.roomCaption}>{ROOM_STRENGTH_COPY.caption}</AppText>
      </View>
      {bars.map((bar) => {
        const color = positionColor(bar.position, isDark, colors.accent);
        const fill = positionBarColor(bar.position, isDark, colors.accent);
        return (
          <View key={bar.position} style={styles.roomBar} testID={`room-bar-${bar.position}`}>
            <View style={styles.roomRow}>
              <AppText style={[styles.roomLabel, { color }]}>{bar.position}</AppText>
              <View style={styles.roomTrack} accessible accessibilityRole="image" accessibilityLabel={`${bar.position} room strength ${bar.value}`}>
                <View style={[styles.roomFill, { width: `${Math.round(bar.fill * 100)}%`, backgroundColor: fill }]} />
                {bar.median !== null ? <View testID={`room-median-${bar.position}`} style={[styles.roomTick, { left: `${Math.round(Math.min(1, Math.max(0, bar.median / 100)) * 100)}%`, backgroundColor: colors.textSecondary }]} /> : null}
              </View>
              <AppText style={styles.roomValue}>{String(bar.value)}</AppText>
            </View>
            {bar.callout ? <AppText style={styles.roomCallout}>{bar.callout}</AppText> : null}
          </View>
        );
      })}
      {anyMedian ? <AppText style={styles.muted}>{ROOM_STRENGTH_COPY.median}</AppText> : null}
    </GlassCard>
  );
}

/** The value split bar ("Where your value sits"): a distinct color per group, 3px gaps, and a legend with a square, label and bold percent. */
export function ValueSplit({ segments, line, colorFor }: { segments: { key: string; label: string; percent: number }[]; line: string; colorFor: (key: string) => string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={{ gap: spacing.sm, paddingHorizontal: spacing.xs }} testID="value-split">
      <AppText style={{ fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary }}>Where your value sits</AppText>
      <View style={styles.splitBar} accessible accessibilityRole="image" accessibilityLabel={line}>
        {segments.filter((s) => s.percent > 0).map((s) => (
          <View key={s.key} style={{ width: `${s.percent}%`, minWidth: 3, backgroundColor: colorFor(s.key) }} />
        ))}
      </View>
      <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {segments.map((s) => (
          <View key={s.key} style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: colorFor(s.key) }]} />
            <AppText style={styles.legendText}>{s.label}</AppText>
            <AppText style={styles.legendPct}>{`${s.percent}%`}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

export type { GroupSummary };

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.sm },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    barLabel: { width: 108, fontSize: FS.caption, color: colors.textSecondary },
    barTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.border },
    barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    barValue: { width: 40, textAlign: 'right', fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    headTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    tileRow: { flexDirection: 'row', gap: 6 },
    tile: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderRadius: radii.md, borderWidth: 1, borderColor: 'transparent', backgroundColor: colors.glassInset },
    meter: { flexDirection: 'row', gap: 2, width: '100%', paddingHorizontal: spacing.xs },
    meterSegment: { flex: 1, height: 4, borderRadius: 2 },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    faceChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    faceChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.glassInset },
    faceChipText: { fontSize: FS.caption, fontWeight: '600', color: colors.textPrimary },
    roomHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    roomTitle: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    roomCaption: { fontSize: FS.bodySm, color: colors.textSecondary },
    roomCard: { gap: spacing.lg },
    roomBar: { gap: spacing.xs },
    roomRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    roomLabel: { width: 32, fontSize: FS.bodySm, fontWeight: '700' },
    roomTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.border, justifyContent: 'center' },
    roomFill: { height: 8, borderRadius: 4 },
    roomTick: { position: 'absolute', width: 2, height: 14, top: -3 },
    roomValue: { width: 36, textAlign: 'right', fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    roomCallout: { paddingLeft: 44, fontSize: FS.bodySm, fontWeight: '600', color: colors.warning },
    splitBar: { flexDirection: 'row', height: 10, gap: 3, borderRadius: 5, overflow: 'hidden' },
    legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
    legendSwatch: { width: 10, height: 10, borderRadius: 3 },
    legendText: { fontSize: FS.caption, color: colors.textSecondary },
    legendPct: { fontSize: FS.caption, fontWeight: '800', color: colors.textPrimary },
  });
}
