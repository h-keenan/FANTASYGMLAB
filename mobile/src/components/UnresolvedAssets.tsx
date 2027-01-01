import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { unresolvedName, unresolvedSideLabel, type UnresolvedAsset } from '../lib/tradeUnresolved';
import { spacing, type ThemeColors, FS } from '../theme';

/** The players or picks the Trade Analyzer could not find, by name, each with its own Remove. Web twin: components/UnresolvedAssets.tsx. */
export default function UnresolvedAssets({ assets, onRemove }: { assets: UnresolvedAsset[]; onRemove: (asset: UnresolvedAsset) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (assets.length === 0) return null;
  return (
    <GlassCard style={styles.card} testID="unresolved-assets">
      {assets.map((asset, index) => (
        <View key={`${asset.side}:${asset.kind}:${asset.id}`} style={[styles.row, index > 0 && styles.divider]}>
          <View style={styles.names}>
            <AppText style={styles.name}>{unresolvedName(asset)}</AppText>
            <AppText style={styles.side}>{unresolvedSideLabel(asset.side)}</AppText>
          </View>
          <Button label="Remove" accessibilityLabel={`Remove ${unresolvedName(asset)}`} variant="secondary" size="sm" onPress={() => onRemove(asset)} />
        </View>
      ))}
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { alignSelf: 'stretch', paddingVertical: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    names: { flex: 1, minWidth: 0 },
    name: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary },
    side: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
