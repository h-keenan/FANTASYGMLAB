import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PlayerName from './PlayerName';
import PositionAccentBar from './PositionAccentBar';
import PlayerMetaLine from './PlayerMetaLine';
import PositionBadge from './PositionBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER, type PlayerRef } from '../lib/playerAnatomy';
import { positionLeadParts, type MetaPart } from '../lib/playerMetaFit';
import { fontWeights, positionBadgeLabel, spacing, type ThemeColors, FS } from '../theme';

/**
 * The compact player card used INSIDE other modules (trade sides, bar rows). The whole card is the tap target and opens the
 * quick view by default (role button, 44pt, PressableScale feedback); `onOpen` opens something else, `nonInteractive="reason"`
 * is for a card inside a control that already acts. Twin of ui/CompactPlayerCard.tsx.
 */
export default function CompactPlayerCard({ player, detail, trailing, testID = 'compact-player-card', onOpen, nonInteractive, shortName = false, stacked = false, compact = false }: { player: PlayerRef; detail?: ReactNode; trailing?: ReactNode; testID?: string; onOpen?: () => void; nonInteractive?: string; /** Trade cards: always "J. Surname" (PlayerName `short`). */ shortName?: boolean; /** Two-column sides (the trade scale): name on line one, position badge left and trailing chips right-aligned on line two. */ stacked?: boolean; /** Trade cards keep the small card (dense photo, position pill): only the trade modules set this. */ compact?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lead = positionLeadParts(player.position, player.position ? positionBadgeLabel(player.position) : null);
  const detailText = typeof detail === 'string' && detail ? detail : null;
  const detailNode = detailText ? null : detail;
  const metaParts: MetaPart[] = [...lead, ...(detailText ? [{ key: 'detail', text: detailText }] : [])];
  const card = stacked ? (
    <View style={[styles.stack, styles.accented]} testID={testID}>
      <PositionAccentBar position={player.position} />
      <View style={styles.identityStacked}>
        <PlayerAvatarSlot player={player} tier="dense" nonInteractive="the whole card is the tap target" />
        <View style={styles.main}>
          <PlayerName name={player.name} short={shortName} style={styles.name} />
          {detail ? <AppText style={styles.detail}>{detail}</AppText> : null}
        </View>
      </View>
      <View style={styles.stackFoot}>
        <PositionBadge position={player.position} />
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>
    </View>
  ) : compact ? (
    <View style={[styles.row, styles.accented]} testID={testID}>
      <PositionAccentBar position={player.position} />
      <View style={styles.identity}>
        <PlayerAvatarSlot player={player} tier="dense" nonInteractive="the whole card is the tap target" />
        <View style={styles.main}>
          <View style={styles.line}>
            <PlayerName name={player.name} short={shortName} style={styles.name} />
            <View style={styles.badge}><PositionBadge position={player.position} /></View>
          </View>
          {detail ? <AppText style={styles.detail}>{detail}</AppText> : null}
        </View>
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  ) : (
    // Module 3 row: the one player-row anatomy (photo 44, name 16 semibold, position in its colour first on the 13 meta line, ONE trailing number).
    <View style={styles.rowFull} testID={testID}>
      <View style={styles.identity}>
        <PlayerAvatarSlot player={player} tier={PLAYER_ROW_TIER} nonInteractive="the whole card is the tap target" />
        <View style={styles.main}>
          <PlayerName name={player.name} short={shortName} style={styles.nameFull} />
          <PlayerMetaLine parts={metaParts} />
          {detailNode ? <AppText style={styles.detail}>{detailNode}</AppText> : null}
        </View>
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
  return (
    <PlayerTap player={player} onOpen={onOpen} nonInteractive={nonInteractive}>
      {card}
    </PlayerTap>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    accented: { paddingLeft: spacing.sm },
    // Narrow widths: the identity block keeps a 160pt floor and the trailing chips wrap to a second line, never squeezing the name.
    row: { minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 },
    identity: { flex: 1, flexBasis: 160, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    badge: { flexShrink: 0 },
    stack: { gap: 2, paddingVertical: 2 },
    identityStacked: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
    stackFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    rowFull: { minHeight: PLAYER_ROW_MIN_HEIGHT, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 },
    main: { flex: 1, minWidth: 0 },
    nameFull: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary, flexShrink: 1 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    name: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    detail: { fontSize: FS.caption, color: colors.textTertiary },
    trailing: { flexShrink: 0, marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 },
  });
}
