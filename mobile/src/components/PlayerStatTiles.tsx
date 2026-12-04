import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import type { PlayerTile } from '../lib/playerPage';
import { spacing, type ThemeColors, FS } from '../theme';

/** The 3-4 big-number tiles under the hero (PPG, usage, last four weeks, next game). Models come from lib/playerPage; nothing renders when none is known. Never red. Web twin: components/player/PlayerStatTiles.tsx. */
export default function PlayerStatTiles({ tiles }: { tiles: readonly PlayerTile[] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (tiles.length === 0) return null;
  const tone = { good: colors.success, neutral: colors.textPrimary, muted: colors.textSecondary } as const;
  return (
    <View style={styles.grid} testID="player-stat-tiles">
      {tiles.map((tile) => (
        <View key={tile.key} style={styles.cell} testID={`player-tile-${tile.key}`}>
          <GlassCard radius="lg" padding="md">
            <AppText style={styles.label}>{tile.label.toUpperCase()}</AppText>
            <AppText style={[styles.value, { color: tone[tile.tone] }]} numberOfLines={1} adjustsFontSizeToFit>
              {tile.value}
            </AppText>
            {tile.sub ? <AppText style={styles.sub}>{tile.sub}</AppText> : null}
          </GlassCard>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    cell: { flexBasis: '48%', flexGrow: 1 },
    label: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.8, color: colors.textTertiary },
    value: { fontSize: FS.display, fontWeight: '800' },
    sub: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
