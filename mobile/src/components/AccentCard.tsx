import React from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';

import GlassCard from './GlassCard';
import { spacing } from '../theme';

/**
 * The one content card (twin of web-next's AccentCard): the frosted glass surface (fill, hairline border, radius, blur) with the
 * same padding everywhere. Apple dark look: no coloured left rail and no glow, so `accent` and `glow` are accepted for existing
 * callers and ignored. A tap target when `onPress` is given.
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
  return (
    <GlassCard padding={compact ? 'md' : 'lg'} style={[styles.gap, style]} onPress={onPress}>
      {children}
    </GlassCard>
  );
}

const styles = StyleSheet.create({ gap: { gap: spacing.sm } });
