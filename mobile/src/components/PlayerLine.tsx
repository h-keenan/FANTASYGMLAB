import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import type { AvatarTier } from '../lib/playerAnatomy';
import PlayerName from './PlayerName';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * One player inside a pop-up: photo, "J. Surname" (never ellipsized, see PlayerName), a small position and team line and an
 * optional value on the right (money and positive value read green via `valueTone`). The one row the trade check-in, the recap
 * and Wrapped share. Twin: web-next/src/components/ui/PlayerLine.tsx.
 */
export default function PlayerLine({
  playerId,
  name,
  position,
  team,
  detail,
  value,
  valueTone = 'neutral',
  tier = 'row',
}: {
  playerId?: string | null;
  name: string;
  position?: string | null;
  team?: string | null;
  /** Extra words after position and team on the small line (e.g. "Top 2 of 12 quarterbacks"). */
  detail?: string | null;
  value?: string | null;
  valueTone?: 'neutral' | 'positive' | 'caution';
  tier?: AvatarTier;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const meta = [position, team, detail].filter(Boolean).join(' · ');
  const valueColor = valueTone === 'positive' ? colors.success : valueTone === 'caution' ? colors.warning : colors.textSecondary;
  return (
    // The whole line opens the player (photo, name and sub-line are one tap target); a line with no player id stays plain.
    <PlayerTap player={{ id: playerId, name, position, team }}>
    <View style={styles.row} testID="player-line">
      <PlayerAvatarSlot player={{ id: playerId, name, position, team }} tier={tier} />
      <View style={styles.text}>
        <PlayerName name={name} short style={styles.name} />
        {meta ? <AppText style={styles.meta}>{meta}</AppText> : null}
      </View>
      {value ? <AppText style={[styles.value, { color: valueColor }]}>{value}</AppText> : null}
    </View>
    </PlayerTap>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    text: { flex: 1, minWidth: 0 },
    name: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.caption, color: colors.textSecondary },
    value: { fontSize: FS.bodySm, fontWeight: '700' },
  });
}
