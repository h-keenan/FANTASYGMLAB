import React, { useEffect, useState, type ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';

import { ENTER, EASE, REDUCED_FADE_MS, claimFirstView, enterRowAnimates, enterRowDelay } from '../lib/motion';
import { SPRING } from '../lib/motion';
import { useReducedMotion } from '../lib/useMotion';

// Twin of web-next/src/components/Enter.tsx (CSS `.enter-hero` / `.enter-list`).
// THE screen entrance (visuals plan 4c): the hero fades in and rises 8px (300ms, the gentle spring), then up to 6 list rows follow
// 40ms apart. Opacity and transform only, so the layout never moves. Reduced motion: a 120ms opacity fade, no rise, no stagger.
// `scope` makes it play once per app session for that screen (a revisit or a recycled list row does not replay); omit it to play on every mount.
const fadeEase = Easing.bezier(...EASE.standard);

function useEnterStyle(play: boolean, delay: number, reduced: boolean) {
  const opacity = useSharedValue(play ? 0 : 1);
  const rise = useSharedValue(play && !reduced ? ENTER.rise : 0);
  useEffect(() => {
    if (!play) return;
    if (reduced) {
      opacity.value = withTiming(1, { duration: REDUCED_FADE_MS, easing: fadeEase });
      return;
    }
    opacity.value = withDelay(delay, withTiming(1, { duration: ENTER.ms, easing: fadeEase }));
    rise.value = withDelay(delay, withSpring(0, SPRING.gentle));
  }, [play, delay, reduced, opacity, rise]);
  return useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: rise.value }] }));
}

/** The hero of a screen (or any one focal block): fades in and rises once on first paint. */
export function HeroEnter({ children, scope, style }: { children: ReactNode; scope?: string; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const [play] = useState(() => (scope ? claimFirstView(`hero:${scope}`) : true));
  const animated = useEnterStyle(play, 0, reduced);
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** One list row of a screen entrance: only the first 6 rows animate, 40ms apart; the rest render plain. */
export function RowEnter({ children, index, scope, style }: { children: ReactNode; index: number; scope: string; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const [play] = useState(() => enterRowAnimates(index) && claimFirstView(`row:${scope}:${index}`));
  const animated = useEnterStyle(play, enterRowDelay(index, reduced), reduced);
  if (!enterRowAnimates(index)) return <>{children}</>;
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
