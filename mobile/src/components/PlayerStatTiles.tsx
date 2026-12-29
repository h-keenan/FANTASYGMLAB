import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import StatTiles, { StatTileFrame, useTileStyles } from './StatTiles';
import { useThemeMode } from '../context/ThemeModeContext';
import TierGems from './TierGems';
import { DELTA_ARROW } from '../lib/colorMeaning';
import { resolvePlayerTier } from '../lib/playerTier';
import { fitTileValueStep, type PlayerTile } from '../lib/playerPage';
import { type ThemeColors, FS } from '../theme';

/** The 3-4 big-number strip under the hero (value, vs trade price, workload, peak; also the season row: PPG, usage, last four weeks, next game): value first, label under it. Models come from lib/playerPage; nothing renders when none is known. Never red. Web twin: components/player/PlayerStatTiles.tsx. */
export default function PlayerStatTiles({ tiles, wrapTile }: { tiles: readonly PlayerTile[]; wrapTile?: (key: string, node: React.ReactElement) => React.ReactElement }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tile0 = useTileStyles();
  if (tiles.length === 0) return null;
  const tone = { good: colors.success, neutral: colors.textPrimary, muted: colors.textSecondary } as const;
  const glyphColor = { up: colors.deltaUp, flat: colors.deltaFlat, down: colors.deltaDown } as const;
  return (
    <StatTiles testID="player-stat-tiles">
      {tiles.map((tile) => {
        const deltaColor = tile.delta != null ? (tile.delta > 0 ? colors.deltaUp : colors.deltaDown) : null;
        const node = (
          <StatTileFrame key={tile.key} testID={`player-tile-${tile.key}`}>
            <View style={tile0.valueSlot}>
              <FitValue
                value={tile.delta != null ? `${DELTA_ARROW[tile.delta > 0 ? 'up' : 'down']} ${tile.value}` : tile.glyph ? `${DELTA_ARROW[tile.glyph]} ${tile.value}` : tile.value}
                color={deltaColor ?? (tile.tier ? resolvePlayerTier(tile.tier, isDark).color : tile.glyph ? glyphColor[tile.glyph] : tone[tile.tone])}
              />
            </View>
            <View style={tile0.labelRow}>
              <AppText style={styles.label} numberOfLines={1}>{tile.label}</AppText>
              {tile.tier ? <TierGems tier={tile.tier} /> : null}
            </View>
            {tile.sub ? <AppText style={styles.sub}>{tile.sub}</AppText> : null}
          </StatTileFrame>
        );
        return wrapTile ? wrapTile(tile.key, node) : node;
      })}
    </StatTiles>
  );
}

// The tile value is the shared tile size (FS.headline) and steps down only when a word would not fit.
const STEP_SIZE = { display: FS.headline, headline: FS.title, title: FS.bodyLg } as const;

/**
 * The big tile value: never breaks inside a word (it wraps only at spaces) and steps down the type ramp
 * (display, headline, title) until its longest word fits the tile width. Web twin: components/ui/FitText.tsx.
 */
function FitValue({ value, color }: { value: string; color: string }) {
  const [width, setWidth] = useState(0);
  const step = width > 0 ? fitTileValueStep(value, width, STEP_SIZE) : 'display';
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <AppText style={{ fontSize: STEP_SIZE[step], fontWeight: '700', color, textAlign: 'left', fontVariant: ['tabular-nums'] }} numberOfLines={1} testID="player-tile-value">
        {value}
      </AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    label: { fontSize: FS.caption, lineHeight: 16, textAlign: 'left', color: colors.textSecondary },
    sub: { fontSize: FS.caption, textAlign: 'left', color: colors.textSecondary },
  });
}
