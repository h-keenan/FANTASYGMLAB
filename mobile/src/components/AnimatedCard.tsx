import React from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';

import GlassCard from './GlassCard';

interface AnimatedCardProps extends Pick<PressableProps, 'onPress' | 'accessibilityLabel' | 'accessibilityHint' | 'testID' | 'disabled'> {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  /** The ONE accent-rim module of a screen (GlassCard `primary`). */
  glow?: boolean;
  /** Accepted and ignored: a card has one rim colour. */
  glowColor?: string;
}

/**
 * Kept so older screens keep compiling: it is GlassCard, nothing else. There is exactly one card in the app (components/GlassCard.tsx,
 * docs/ui-patterns.md "One look"); a screen written today uses GlassCard directly. A pressable AnimatedCard is a GlassCard `onPress`.
 */
export default function AnimatedCard({ style, children, glow, glowColor: _glowColor, onPress, accessibilityLabel, testID, disabled }: AnimatedCardProps) {
  return (
    <GlassCard primary={glow} onPress={onPress && !disabled ? () => onPress({} as never) : undefined} accessibilityLabel={accessibilityLabel} testID={testID} style={style}>
      {children}
    </GlassCard>
  );
}
