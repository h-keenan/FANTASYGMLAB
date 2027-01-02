import React, { useEffect, useRef, type ReactNode } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';

import { SkeletonBlock } from './Skeleton';
import { SETTLE_DEADLINE_MS } from '../lib/settle';
import { MOTION_MS } from '../lib/motion';
import { radii } from '../theme';
import { useReducedMotion } from '../lib/useMotion';
import { SettleContext, useSettleGate, useSettleSource } from '../lib/useSettle';

/**
 * THE "page settles together" piece (twin of web-next/src/components/SettleGate.tsx; docs/ui-patterns.md, "Page settles together").
 * While the sources that draw the top of the screen are loading, `skeleton` (the screen's own silhouette from components/Skeleton.tsx,
 * it carries the one screen-reader status) shows; `children` are already mounted behind it (display none) so they load and report.
 * When every module that called `useSettleSource` has answered, `ownAnswered` is true, or SETTLE_DEADLINE_MS passes, the skeleton is
 * swapped for the screen in one step with one fade (opacity only, native driver, none under Reduce Motion). Nothing remounts, and a
 * screen that has been shown never goes back to its skeleton. A module still out keeps its own reserved slot (SettleSlot).
 */
export default function SettleGate({
  ownAnswered = true,
  skeleton,
  children,
  deadlineMs = SETTLE_DEADLINE_MS,
  style,
}: {
  ownAnswered?: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  deadlineMs?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { store, settled, animate } = useSettleGate(ownAnswered, deadlineMs);
  const reduced = useReducedMotion();
  const fade = useRef(new Animated.Value(1)).current;
  const faded = useRef(false);
  useEffect(() => {
    if (!settled || faded.current) return;
    faded.current = true;
    if (!animate || reduced) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: MOTION_MS.fast, useNativeDriver: true }).start();
  }, [settled, animate, reduced, fade]);
  return (
    <SettleContext.Provider value={store}>
      {settled ? null : skeleton}
      <Animated.View style={[style, settled ? { opacity: fade } : { display: 'none' }]} testID="settle-body">
        {children}
      </Animated.View>
    </SettleContext.Provider>
  );
}

/**
 * For a screen whose reads all live in its own hooks (React Query): `useSettleGate` decides when to stop showing the skeleton, and this
 * wraps what is shown then so it arrives with the same one fade. Under Reduce Motion, or when it was ready at once, it just shows.
 */
export function SettleReveal({ animate, children, style }: { animate: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const fade = useRef(new Animated.Value(animate && !reduced ? 0 : 1)).current;
  useEffect(() => {
    if (!animate || reduced) return;
    Animated.timing(fade, { toValue: 1, duration: MOTION_MS.fast, useNativeDriver: true }).start();
  }, [animate, reduced, fade]);
  return <Animated.View style={[style, { opacity: fade }]}>{children}</Animated.View>;
}

/** A module's reserved place: holds `height` as a skeleton block until its own source has answered, and reports to the nearest gate. */
export function SettleSlot({ answered, height, children }: { answered: boolean; height: number; children: ReactNode }) {
  useSettleSource(answered);
  if (!answered) {
    return (
      <View testID="settle-slot">
        <SkeletonBlock height={height} radius={radii.lg} />
      </View>
    );
  }
  return <>{children}</>;
}
