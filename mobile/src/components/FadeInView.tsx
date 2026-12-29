import React, { useEffect } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

/**
 * Fades (opacity) and nudges (translateY) its children in over ~150ms when
 * mounted. Opacity/transform only, so layout never moves; skipped entirely
 * when the OS asks for reduced motion. Runs on the UI thread (Reanimated), not through the JS-driven Animated API.
 */
export default function FadeInView({
  children,
  style,
  durationMs = 150,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  durationMs?: number;
}) {
  const reduce = useReducedMotion();
  const progress = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    progress.value = reduce ? 1 : withTiming(1, { duration: durationMs });
  }, [progress, durationMs, reduce]);
  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: 4 * (1 - progress.value) }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
