import React, { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import { Collapse } from './Presence';
import { useThemeMode } from '../context/ThemeModeContext';
import { VERSUS_AVATAR, VERSUS_NARROW_AVATAR_SCALE, VERSUS_NARROW_BELOW, VERSUS_ROW_MIN_HEIGHT, VERSUS_STACK_BELOW, type VersusLead } from '../lib/versusRow';
import { photoPx } from '../lib/playerAnatomy';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE player-by-player row (twin of web-next/src/components/ui/VersusRow.tsx; facts in lib/versusRow.ts): your player on the left,
 * theirs mirrored on the right, the position centred between them. Each side is the 40 avatar, the score (projected before the game,
 * real points once it is live or final, 17 bold; the higher side in primary text, the lower one muted) with the name (13, never cut)
 * under it and one optional small line (status mark, "proj 15.7"). The centre opens the row (chevron); "Close" (amber) sits under
 * the position only on the rows that decide the matchup. Rows live in ONE list with thin lines between them, inside the module's own
 * card. Matchup "Lineup comparison" and the Fantasy Sim matchup sheet both use it.
 */
export interface VersusSide {
  avatar: ReactNode;
  /** The score as drawn; null draws nothing. */
  score: string | null;
  lead: VersusLead;
  name: ReactNode;
  /** 12 muted line under the name: the game status mark, "proj 15.7". */
  small?: ReactNode;
  /** Wraps the face and text in the tap target that opens the player (the screen's own). */
  wrap?: (content: ReactNode) => ReactNode;
  /** A slot with nobody in it: drawn instead of the face and score. */
  empty?: ReactNode;
}

function Side({ side, end }: { side: VersusSide | null; end: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const screenW = useWindowDimensions().width;
  const narrow = screenW < VERSUS_NARROW_BELOW;
  const stacked = screenW < VERSUS_STACK_BELOW;
  if (!side) return <View style={styles.side} />;
  if (side.empty) return <View style={[styles.side, end && styles.sideEnd]}>{side.empty}</View>;
  const nameNode = typeof side.name === 'string' ? <AppText style={[styles.name, end && styles.alignEnd]}>{side.name}</AppText> : side.name;
  const scoreNode = side.score != null ? <AppText style={[styles.score, { color: side.lead === 'lose' ? colors.textTertiary : colors.textPrimary }, end && styles.alignEnd]} testID="versus-score">{side.score}</AppText> : null;
  const smallNode = side.small ? <View style={[styles.small, end && styles.smallEnd]}>{side.small}</View> : null;
  // Under 360pt: the photo a quarter smaller beside the score, and the name and small line under both across the whole side, so the name
  // is never squeezed into the few points left beside the photo (web: the same layout in ui.css `.versus-body`).
  const content = stacked ? (
    <View style={styles.narrowBody}>
      <View style={[styles.narrowTop, end && styles.sideBodyEnd]}>
        {narrow ? (
          <View style={styles.narrowAvatar}>
            <View style={styles.narrowAvatarInner}>{side.avatar}</View>
          </View>
        ) : (
          side.avatar
        )}
        <View style={styles.narrowScore}>{scoreNode}</View>
      </View>
      <View style={[styles.narrowText, end && styles.textEnd]}>
        {nameNode}
        {smallNode}
      </View>
    </View>
  ) : (
    <View style={[styles.sideBody, end && styles.sideBodyEnd]}>
      {side.avatar}
      <View style={[styles.text, end && styles.textEnd]}>
        {scoreNode}
        {nameNode}
        {smallNode}
      </View>
    </View>
  );
  return <View style={styles.side}>{side.wrap ? side.wrap(content) : content}</View>;
}

export default function VersusRow({
  mine,
  theirs,
  position,
  close = false,
  open,
  onToggle,
  expanded,
  first = false,
  centerLabel,
}: {
  mine: VersusSide | null;
  theirs: VersusSide | null;
  /** The position, drawn as the shared coloured glyph (PositionBadge). */
  position: ReactNode;
  /** This row is one of the closest still in play. */
  close?: boolean;
  open?: boolean;
  onToggle?: () => void;
  /** What opens under the row; without it the centre is not a button and draws no chevron. */
  expanded?: ReactNode;
  first?: boolean;
  centerLabel: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const narrow = useWindowDimensions().width < VERSUS_NARROW_BELOW;
  const centre = (
    <>
      {position}
      {close ? <AppText style={styles.close} testID="slot-close">Close</AppText> : null}
      {expanded != null ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} /> : null}
    </>
  );
  return (
    <View style={[styles.row, !first && styles.rowLine]} testID="slot-row">
      <View style={styles.grid}>
        <Side side={mine} end={false} />
        {expanded != null ? (
          <Pressable style={[styles.centre, narrow && styles.centreNarrow]} hitSlop={{ left: 4, right: 4 }} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open === true }} accessibilityLabel={centerLabel}>
            {centre}
          </Pressable>
        ) : (
          <View style={[styles.centre, narrow && styles.centreNarrow]}>{centre}</View>
        )}
        <Side side={theirs} end />
      </View>
      {expanded != null ? (
        <Collapse open={open === true}>
          <View style={styles.expanded} testID="slot-expanded">{expanded}</View>
        </Collapse>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { gap: spacing.xs },
    rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    grid: { flexDirection: 'row', alignItems: 'stretch', minHeight: VERSUS_ROW_MIN_HEIGHT, gap: spacing.xs },
    side: { flex: 1, minWidth: 0, justifyContent: 'center', paddingVertical: spacing.sm },
    sideEnd: { alignItems: 'flex-end' },
    sideBodyEnd: { flexDirection: 'row-reverse' },
    sideBody: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    text: { flex: 1, minWidth: 0, gap: 2 },
    textEnd: { alignItems: 'flex-end' },
    score: { fontSize: FS.titleSm, fontWeight: fontWeights.bold, fontVariant: ['tabular-nums'] },
    name: { fontSize: FS.label, color: colors.textSecondary },
    small: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    smallEnd: { justifyContent: 'flex-end' },
    narrowBody: { gap: 2 },
    narrowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    narrowAvatar: { width: photoPx(VERSUS_AVATAR) * VERSUS_NARROW_AVATAR_SCALE, height: photoPx(VERSUS_AVATAR) * VERSUS_NARROW_AVATAR_SCALE, alignItems: 'center', justifyContent: 'center' },
    narrowAvatarInner: { transform: [{ scale: VERSUS_NARROW_AVATAR_SCALE }] },
    narrowScore: { flex: 1, minWidth: 0 },
    narrowText: { gap: 2 },
    alignEnd: { textAlign: 'right' },
    centreNarrow: { width: 36 },
    centre: { width: 44, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 44 },
    close: { fontSize: FS.label, fontWeight: fontWeights.semibold, color: colors.warning },
    expanded: { gap: spacing.sm, paddingBottom: spacing.sm },
  });
}
