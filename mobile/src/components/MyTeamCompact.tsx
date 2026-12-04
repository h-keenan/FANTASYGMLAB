import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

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
import { StatusRingMark } from './StatusHeader';
import { useThemeMode } from '../context/ThemeModeContext';
import type { FacePlayer, GroupSummary, LineupFace, RankBar, StrengthTile, TileTone } from '../lib/myTeamCompact';
import type { StatusRing } from '../lib/statusHeader';
import { radii, spacing, type ThemeColors, FS } from '../theme';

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
        <AppText style={{ marginLeft: 4, fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary }}>{`+${extra}`}</AppText>
      ) : null}
    </View>
  );
}

export interface HeroChip {
  key: string;
  label: string;
  value: string;
  onPress?: () => void;
}

/** Rank ring + identity chip + the one team-value number, then three small stat chips. Twin of web TeamHeroCompact. */
export function TeamHeroCompact({ ring, archetype, value, context, chips }: { ring: StatusRing | null; archetype?: string | null; value: string; context: string | null; chips: HeroChip[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.card} testID="team-hero">
      <View style={styles.heroRow}>
        {ring ? <StatusRingMark ring={ring} size={48} /> : null}
        <View style={styles.heroText}>
          {archetype ? <ToneBadge solid label={archetype} color={colors.accent} textColor={colors.onAccent} style={{ alignSelf: 'flex-start' }} /> : null}
          <AppText style={styles.heroValue}>
            {value}
            <AppText style={styles.heroValueLabel}>{' team value'}</AppText>
          </AppText>
          {context ? (
            <AppText style={styles.muted} numberOfLines={1}>
              {context}
            </AppText>
          ) : null}
        </View>
      </View>
      <View style={styles.chipRow}>
        {chips.map((chip) => {
          const body = (
            <>
              <AppText style={styles.chipValue}>{chip.value}</AppText>
              <AppText style={styles.chipLabel}>{chip.label}</AppText>
            </>
          );
          return chip.onPress ? (
            <PressableScale key={chip.key} style={styles.chip} onPress={chip.onPress} accessibilityRole="link" accessibilityLabel={`${chip.label} ${chip.value}`} testID={`hero-chip-${chip.key}`}>
              {body}
            </PressableScale>
          ) : (
            <View key={chip.key} style={styles.chip} testID={`hero-chip-${chip.key}`}>
              {body}
            </View>
          );
        })}
      </View>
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
  onTrade,
  onOpenPlayer,
  notes,
  needsModel,
}: {
  tiles: StrengthTile[];
  need: string | null;
  primary: { label: string; onPress: () => void } | null;
  onTrade: (() => void) | null;
  onOpenPlayer: (p: FacePlayer) => void;
  notes?: ReactNode;
  /** The numbers behind each room (slot ranks, depth, aging, future gap): opens under the tile, and can headline "No glaring needs". */
  needsModel?: NeedsModelLike | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState<string | null>(null);
  const active = tiles.find((t) => t.position === open) ?? null;
  const activeRoom = active ? needsRoom(needsModel, active.position) : null;
  const headline = need ? null : needsHeadlineChip(needsModel);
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
      <View style={styles.tileRow}>
        {tiles.map((tile) => {
          const color = toneColor(tile.tone, colors);
          const isOpen = open === tile.position;
          return (
            <PressableScale
              key={tile.position}
              style={[styles.tile, isOpen && { borderColor: color }]}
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
      {primary || onTrade ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {primary ? <Button label={primary.label} size="sm" onPress={primary.onPress} style={{ flex: 1 }} /> : null}
          {onTrade ? <Button label="Trade ideas" size="sm" variant={primary ? 'accentOutline' : 'primary'} onPress={onTrade} style={{ flex: 1 }} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** The starters as a face grid: slot badge on the photo, surname, projection; amber ring + caption for locked/hurt. */
export function LineupFaces({ faces, title, health, notes, onOpen }: { faces: LineupFace[]; title: string; health: { label: string; tone: 'success' | 'warning' }; notes?: ReactNode; onOpen: (p: FacePlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.card} testID="lineup-faces">
      <View style={styles.headRow}>
        <AppText style={styles.headTitle}>{title}</AppText>
        <View style={{ flex: 1 }} />
        <ToneBadge label={health.label} color={health.tone === 'success' ? colors.success : colors.warning} />
      </View>
      {notes}
      <View style={styles.grid}>
        {faces.map((face) => {
          const flagged = face.flag != null;
          return (
            <PressableScale
              key={face.player.player_id}
              style={styles.face}
              onPress={() => onOpen(face.player)}
              accessibilityRole="button"
              accessibilityLabel={`${face.player.name ?? 'Player'}, ${face.slot}${face.flag ? `, ${face.flag}` : ''}. Open player`}
              testID="lineup-face"
            >
              <View style={[styles.faceRing, flagged && { borderColor: colors.warning }]}>
                <PlayerAvatarSlot player={ref(face.player)} tier="card" nonInteractive="the whole tile opens the player" />
                <View style={styles.slotBadge}>
                  <AppText style={styles.slotText}>{face.slot}</AppText>
                </View>
              </View>
              <AppText style={styles.faceName} numberOfLines={1}>
                {face.surname}
              </AppText>
              <AppText style={[styles.faceFigure, { color: flagged ? colors.warning : colors.accent }]} numberOfLines={1}>
                {face.flag ?? face.figure}
              </AppText>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

/** The value split bar: "Where your value sits". */
export function ValueSplit({ segments, line, colorFor }: { segments: { key: string; percent: number }[]; line: string; colorFor: (key: string) => string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={{ gap: 4, paddingHorizontal: 4 }} testID="value-split">
      <AppText style={[styles.muted, { fontWeight: '800' }]}>Where your value sits</AppText>
      <View style={styles.splitBar} accessible accessibilityRole="image" accessibilityLabel={line}>
        {segments.map((s) => (
          <View key={s.key} style={{ width: `${s.percent}%`, backgroundColor: colorFor(s.key) }} />
        ))}
      </View>
      <AppText style={styles.muted}>{line}</AppText>
    </View>
  );
}

export type { GroupSummary };

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.sm },
    heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    heroText: { flex: 1, minWidth: 0, gap: 2 },
    heroValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    heroValueLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    chipRow: { flexDirection: 'row', gap: spacing.sm },
    chip: { flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: radii.md, backgroundColor: colors.glassInset },
    chipValue: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    chipLabel: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    barLabel: { width: 108, fontSize: FS.caption, color: colors.textSecondary },
    barTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.border },
    barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    barValue: { width: 40, textAlign: 'right', fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    headTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    tileRow: { flexDirection: 'row', gap: 6 },
    tile: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingVertical: spacing.sm, paddingHorizontal: 4, borderRadius: radii.md, borderWidth: 1, borderColor: 'transparent', backgroundColor: colors.glassInset },
    meter: { flexDirection: 'row', gap: 2, width: '100%', paddingHorizontal: 4 },
    meterSegment: { flex: 1, height: 4, borderRadius: 2 },
    body: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    faceChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    faceChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 8, borderRadius: 999, backgroundColor: colors.glassInset },
    faceChipText: { fontSize: FS.caption, fontWeight: '600', color: colors.textPrimary },
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
    face: { width: '20%', alignItems: 'center', gap: 2 },
    faceRing: { borderRadius: 999, borderWidth: 2, borderColor: 'transparent', padding: 1 },
    slotBadge: { position: 'absolute', bottom: -4, alignSelf: 'center', paddingHorizontal: 4, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    slotText: { fontSize: FS.caption, fontWeight: '800', color: colors.textPrimary },
    faceName: { marginTop: 4, fontSize: FS.caption, fontWeight: '600', color: colors.textPrimary },
    faceFigure: { fontSize: FS.caption, fontWeight: '700' },
    splitBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' },
  });
}
