import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { isOffline, subscribeConnectivity } from '../lib/connectivity';
import { OFFLINE_ACTIONS_PAUSED_TEXT } from '../lib/offlineToday';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one-line "actions are paused" pill on Today while the device is offline (the view is the last-known one; the shared
 * OfflineBanner says how old). Floats above the bottom orb and takes no layout space. Web twin: components/TodayUpdatingPill.tsx.
 */
export default function TodayOfflinePill({ bottom }: { bottom: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [offline, setOfflineState] = useState(isOffline());
  useEffect(() => subscribeConnectivity(setOfflineState), []);
  if (!offline) return null;
  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="none">
      <View style={styles.pill} accessibilityRole="text" testID="today-offline-pill">
        <AppText style={styles.text}>{OFFLINE_ACTIONS_PAUSED_TEXT}</AppText>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: spacing.lg },
    pill: { borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
    text: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary, textAlign: 'center' },
  });
}
