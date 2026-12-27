import React, { useMemo } from 'react';
import { Pressable, StyleSheet, ViewStyle, type PressableProps } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useThemeMode } from '../context/ThemeModeContext';
import { motion, radii, spacing, type ThemeColors } from '../theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface AnimatedCardProps extends PressableProps {
  style?: ViewStyle;
  children: React.ReactNode;
  /** Accepted and ignored: the Apple dark look has no rim, glow or gradient (docs/ui-patterns.md). Kept so callers need no change. */
  glow?: boolean;
  /** Accepted and ignored, see `glow`. */
  glowColor?: string;
}

/**
 * The app's single card primitive: a solid surface, hairline border, 12pt radius, no shadow, and a quick spring press
 * animation matching iOS's native list-row/button feel. `style` can override padding/layout.
 */
export default function AnimatedCard({ style, children, glow: _glow, glowColor: _glowColor, onPressIn, onPressOut, ...rest }: AnimatedCardProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      style={[styles.card, style, animatedStyle]}
      onPressIn={(e) => {
        scale.value = withSpring(0.97, motion.pressSpring);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, motion.pressSpring);
        onPressOut?.(e);
      }}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );

}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: spacing.lg,
    },
  });
}
