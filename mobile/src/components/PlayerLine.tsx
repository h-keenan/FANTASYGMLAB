import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PlayerAvatar from './PlayerAvatar';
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
  value,
  valueTone = 'neutral',
  avatarSize = 32,
}: {
  playerId?: string | null;
  name: string;
  position?: string | null;
  team?: string | null;
  value?: string | null;
  valueTone?: 'neutral' | 'positive' | 'caution';
  avatarSize?: number;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const meta = [position, team].filter(Boolean).join(' · ');
  const valueColor = valueTone === 'positive' ? colors.success : valueTone === 'caution' ? colors.warning : colors.textSecondary;
  return (
    <View style={styles.row} testID="player-line">
      <PlayerAvatar playerId={playerId} size={avatarSize} name={name} position={position} team={team} />
      <View style={styles.text}>
        <PlayerName name={name} short style={styles.name} />
        {meta ? <AppText style={styles.meta}>{meta}</AppText> : null}
      </View>
      {value ? <AppText style={[styles.value, { color: valueColor }]}>{value}</AppText> : null}
    </View>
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
