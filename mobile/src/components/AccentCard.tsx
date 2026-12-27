import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { spacing } from '../theme';

/**
 * The one open block (twin of web-next's AccentCard; Apple dark: no card, no coloured rail, no glow): content under a hairline
 * with the same vertical padding everywhere. `accent` and `glow` are accepted for existing callers and ignored.
 */
export default function AccentCard({
  compact = false,
  style,
  children,
  onPress,
}: {
  accent?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  glow?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useThemeMode();
  const flat = StyleSheet.flatten<ViewStyle>([
    { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingVertical: compact ? spacing.md : spacing.lg },
    styles.gap,
    style,
  ]);
  if (onPress) {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={flat}>
        {children}
      </Pressable>
    );
  }
  return <View style={flat}>{children}</View>;
}

const styles = StyleSheet.create({ gap: { gap: spacing.sm } });
