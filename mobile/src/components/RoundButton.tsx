import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import type { IconName } from '../lib/iconNames';
import { layout, radii, type ThemeColors } from '../theme';

/**
 * The round icon button (44, `layout.roundButton`): close X on every sheet and pop-up (through `SheetCloseButton`), Back in the welcome
 * steps, the lobby's Settings, story arrows. Always named (`label`); pressed feedback is PressableScale's (a slight scale and dim,
 * off under Reduce Motion). Twin: web-next/src/components/ui/RoundButton.tsx.
 */
export default function RoundButton({ icon, label, onPress, style, testID }: { icon: IconName; label: string; onPress: () => void; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={[styles.disc, style]}>
      <View pointerEvents="none">
        <Icon name={icon} size="md" color={colors.textPrimary} />
      </View>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    disc: {
      width: layout.roundButton,
      height: layout.roundButton,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.glassInputBorder,
      backgroundColor: colors.glassInput,
    },
  });
}
