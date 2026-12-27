import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE tooltip (Apple dark look; twin of web-next's components/ui/Tooltip.tsx). A short plain-language hint on a control
 * with no room for a label: tap to show, tap again (or tap elsewhere in the control) to hide. One or two lines only; longer
 * help is an InfoMark, which opens the shared sheet.
 */
export default function Tooltip({ text, children, testID = 'tooltip' }: { text: string; children: ReactNode; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.wrap} testID={testID}>
      <PressableScale onPress={() => setShown((s) => !s)} accessibilityRole="button" accessibilityHint={text} accessibilityState={{ expanded: shown }}>
        {children}
      </PressableScale>
      {shown ? (
        <View style={styles.bubble} accessibilityLiveRegion="polite" pointerEvents="none">
          <AppText style={styles.text}>{text}</AppText>
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { alignItems: 'center' },
    bubble: { position: 'absolute', bottom: '100%', marginBottom: spacing.xs, maxWidth: 240, minWidth: 80, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: colors.backgroundElevated, borderRadius: radii.sm, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.borderStrong },
    text: { fontSize: FS.label, color: colors.textPrimary, textAlign: 'center' },
  });
}
