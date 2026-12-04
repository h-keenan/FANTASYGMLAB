import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import TierGems from './TierGems';
import { DELTA_ARROW } from '../lib/colorMeaning';
import { resolvePlayerTier } from '../lib/playerTier';
import { fitTileValueStep, type PlayerTile } from '../lib/playerPage';
import { spacing, type ThemeColors, FS } from '../theme';

/** The 3-4 big-number tiles under the hero (PPG, usage, last four weeks, next game). Models come from lib/playerPage; nothing renders when none is known. Never red. Web twin: components/player/PlayerStatTiles.tsx. */
export default function PlayerStatTiles({ tiles }: { tiles: readonly PlayerTile[] }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (tiles.length === 0) return null;
  const tone = { good: colors.success, neutral: colors.textPrimary, muted: colors.textSecondary } as const;
  const glyphColor = { up: colors.deltaUp, flat: colors.deltaFlat, down: colors.deltaDown } as const;
  return (
    <View style={styles.grid} testID="player-stat-tiles">
      {tiles.map((tile) => (
        <View key={tile.key} style={styles.cell} testID={`player-tile-${tile.key}`}>
          <GlassCard radius="lg" padding="md">
            <AppText style={styles.label}>{tile.label.toUpperCase()}</AppText>
            <FitValue value={tile.glyph ? `${DELTA_ARROW[tile.glyph]} ${tile.value}` : tile.value} color={tile.tier ? resolvePlayerTier(tile.tier, isDark).color : tile.glyph ? glyphColor[tile.glyph] : tone[tile.tone]} />
            {tile.tier ? <TierGems tier={tile.tier} /> : null}
            {tile.sub ? <AppText style={styles.sub}>{tile.sub}</AppText> : null}
          </GlassCard>
        </View>
      ))}
    </View>
  );
}

const STEP_SIZE = { display: FS.display, headline: FS.headline, title: FS.title } as const;

/**
 * The big tile value: never breaks inside a word (it wraps only at spaces) and steps down the type ramp
 * (display, headline, title) until its longest word fits the tile width. Web twin: components/ui/FitText.tsx.
 */
function FitValue({ value, color }: { value: string; color: string }) {
  const [width, setWidth] = useState(0);
  const step = width > 0 ? fitTileValueStep(value, width, STEP_SIZE) : 'display';
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <AppText style={{ fontSize: STEP_SIZE[step], fontWeight: '800', color }} numberOfLines={2} testID="player-tile-value">
        {value}
      </AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    cell: { flexBasis: '48%', flexGrow: 1 },
    label: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.8, color: colors.textTertiary },
    sub: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
