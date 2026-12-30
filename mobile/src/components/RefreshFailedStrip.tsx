import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { useThemeMode } from '../context/ThemeModeContext';
import { REFRESH_FAILED_RETRY, REFRESH_FAILED_TEXT } from '../lib/loadState';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The one inline "could not refresh, Retry" strip (lib/loadState.ts): shown above data that stays on screen after a failed
 * refresh. A quiet neutral line plus a text Retry, never red, never a replacement for the content. Twin of web's RefreshFailedStrip.
 */
export default function RefreshFailedStrip({ onRetry, text = REFRESH_FAILED_TEXT, testID = 'refresh-failed-strip' }: { onRetry: () => void; text?: string; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.row} accessibilityRole="alert" testID={testID}>
      <AppText style={styles.text}>{text}</AppText>
      <Button label={REFRESH_FAILED_RETRY} variant="ghost" size="sm" onPress={onRetry} accessibilityLabel={`${REFRESH_FAILED_RETRY}, refresh again`} testID={`${testID}-retry`} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    text: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
