import React, { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import AppText from './AppText';
import StatTiles, { StatTileFrame, useTileStyles } from './StatTiles';
import { useThemeMode } from '../context/ThemeModeContext';
import TierGems from './TierGems';
import { DELTA_ARROW } from '../lib/colorMeaning';
import { resolvePlayerTier } from '../lib/playerTier';
import { fitTileValueStep, type PlayerTile } from '../lib/playerPage';
import { type ThemeColors, FS, spacing } from '../theme';

/** The 3-4 big-number strip under the hero (value, vs trade price, workload, peak; also the season row: PPG, usage, last four weeks, next game): value first, label under it. Models come from lib/playerPage; nothing renders when none is known. Never red. Web twin: components/player/PlayerStatTiles.tsx. */
export default function PlayerStatTiles({ tiles, wrapTile, compact = false }: { /** One-line strip (the player page): smaller values, four across, two by two under 360pt wide. */ compact?: boolean; tiles: readonly PlayerTile[]; wrapTile?: (key: string, node: React.ReactElement) => React.ReactElement }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tile0 = useTileStyles();
  const { width } = useWindowDimensions();
  if (tiles.length === 0) return null;
  const tone = { good: colors.success, neutral: colors.textPrimary, muted: colors.textSecondary } as const;
  const glyphColor = { up: colors.deltaUp, flat: colors.deltaFlat, down: colors.deltaDown } as const;
  const nodes = tiles.map((tile) => {
        const deltaColor = tile.delta != null ? (tile.delta > 0 ? colors.deltaUp : colors.deltaDown) : null;
        const node = (
          <StatTileFrame key={tile.key} testID={`player-tile-${tile.key}`} style={compact ? styles.compactFrame : undefined}>
            <View style={[tile0.valueSlot, compact && styles.compactSlot]}>
              <FitValue
                sizes={compact ? COMPACT_STEP_SIZE : STEP_SIZE}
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
  });
  // Compact: rows of four (two under 360pt wide); a short last row keeps the same tile width with empty cells.
  const perRow = compact ? (width < 360 ? 2 : 4) : nodes.length;
  if (compact && nodes.length > perRow) {
    const rows: React.ReactElement[][] = [];
    for (let i = 0; i < nodes.length; i += perRow) {
      const row = nodes.slice(i, i + perRow);
      while (row.length < perRow) row.push(<View key={`pad-${i}-${row.length}`} />);
      rows.push(row);
    }
    return (
      <View style={styles.rows} testID="player-stat-tiles">
        {rows.map((row, index) => (
          <StatTiles key={index}>{row}</StatTiles>
        ))}
      </View>
    );
  }
  return <StatTiles testID="player-stat-tiles">{nodes}</StatTiles>;
}

// The tile value is the shared tile size (FS.headline) and steps down only when a word would not fit.
const STEP_SIZE = { display: FS.headline, headline: FS.title, title: FS.bodyLg } as const;
const COMPACT_STEP_SIZE = { display: FS.title, headline: FS.bodyLg, title: FS.body } as const;

/**
 * The big tile value: never breaks inside a word (it wraps only at spaces) and steps down the type ramp
 * (display, headline, title) until its longest word fits the tile width. Web twin: components/ui/FitText.tsx.
 */
function FitValue({ value, color, sizes = STEP_SIZE }: { value: string; color: string; sizes?: Record<'display' | 'headline' | 'title', number> }) {
  const [width, setWidth] = useState(0);
  const step = width > 0 ? fitTileValueStep(value, width, sizes) : 'display';
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <AppText style={{ fontSize: sizes[step], fontWeight: '700', color, textAlign: 'left', fontVariant: ['tabular-nums'] }} numberOfLines={1} testID="player-tile-value">
        {value}
      </AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    rows: { gap: spacing.sm },
    compactFrame: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
    compactSlot: { height: 28 },
    label: { fontSize: FS.caption, lineHeight: 16, textAlign: 'left', color: colors.textSecondary },
    sub: { fontSize: FS.caption, textAlign: 'left', color: colors.textSecondary },
  });
}
