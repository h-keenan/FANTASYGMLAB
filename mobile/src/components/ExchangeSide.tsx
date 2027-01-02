import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import AppText from './AppText';
import { TradeAssetList } from './TradeAssetRow';
import { useThemeMode } from '../context/ThemeModeContext';
import type { PresentationAsset } from '../lib/api';
import { TRADE_SIDE_LABEL } from '../lib/tradeSideLabels';
import { type ThemeColors, FS } from '../theme';

/**
 * One side of a trade package: send (neutral grey dot, never red: nothing the user gives up is a verdict) or get (green dot), an
 * uppercase label, an optional side total, and the asset rows on a faint
 * wash of the side's own color. Mirrors web-next's `ExchangeSide`
 * (components/TradeAssetExchange.tsx) so Dashboard, GM Plan, Trade Hub,
 * Finder and Portfolio signals stop carrying five local copies.
 */
export default function ExchangeSide({
  side,
  label,
  assets,
  total,
  onPressPlayer,
  onPressPick,
  style,
}: {
  side: 'send' | 'get';
  /** Override the default label ("You send" / "You get"), e.g. TRADE_SIDE_LABEL.receive. */
  label?: string;
  assets: PresentationAsset[];
  total?: number | null;
  onPressPlayer?: (asset: PresentationAsset) => void;
  onPressPick?: (asset: PresentationAsset) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const color = side === 'get' ? colors.successText : colors.textSecondary;
  return (
    <View style={[styles.side, style]}>
      <View style={styles.labelRow}>
        <AppText style={[styles.label, { color }]}>{label ?? TRADE_SIDE_LABEL[side]}</AppText>
        {total != null ? <AppText style={[styles.total, { color }]}>{Math.round(total).toLocaleString('en-US')}</AppText> : null}
      </View>
      {assets.length === 0 ? (
        <AppText style={styles.none}>None selected</AppText>
      ) : (
        <View style={styles.list}>
          <TradeAssetList assets={assets} onPressPlayer={onPressPlayer} onPressPick={onPressPick} />
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    side: { gap: 4, minWidth: 0 },
    labelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 6, minHeight: 28 },
    label: { fontSize: FS.body, fontWeight: '600' },
    total: { fontSize: FS.body, fontWeight: '600', fontVariant: ['tabular-nums'] },
    none: { fontSize: FS.label, color: colors.textTertiary },
    list: {},
  });
}
