import React, { useEffect, useState } from 'react';
import { InteractionManager, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/**
 * Mount the below-the-fold part of a heavy page AFTER the screen has painted and its push transition has finished.
 *
 * A page that creates thousands of elements in its first render freezes the tap (and the slide) for as long as that takes. The part the
 * person sees first renders at once; the rest follows in `stage` order, one idle turn apart, so no single turn is long. While it waits,
 * a spacer of `minHeight` holds the room the content will take, so nothing above it moves when it appears. It renders its children as
 * a plain fragment (no wrapper view), so the parent's gap and layout are exactly what they were. Once shown it stays shown (a kept-alive
 * tab never pays again).
 *
 * `settleMs` is how long to wait for the transition end when none arrives (a tab root has no push transition: pass a small one).
 * `immediate` skips the wait (for example when a deep link needs a deferred section to be there).
 */
export default function AfterFirstPaint({
  stage = 1,
  minHeight = 0,
  settleMs = 350,
  immediate = false,
  children,
}: {
  stage?: number;
  minHeight?: number;
  settleMs?: number;
  immediate?: boolean;
  children: React.ReactNode;
}) {
  const ready = useAfterFirstPaint(stage, settleMs, immediate);
  if (!ready) return minHeight > 0 ? <View style={{ minHeight }} pointerEvents="none" /> : null;
  return <>{children}</>;
}

export function useAfterFirstPaint(stage = 1, settleMs = 350, immediate = false): boolean {
  const navigation = useNavigation();
  const [ready, setReady] = useState(immediate);
  useEffect(() => {
    if (ready) return undefined;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let task: { cancel: () => void } | undefined;
    const go = () => {
      if (done) return;
      done = true;
      task = InteractionManager.runAfterInteractions(() => {
        timer = setTimeout(() => setReady(true), Math.max(0, stage - 1) * 60);
      });
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 'transitionEnd' is a native-stack event
    const sub = (navigation as any).addListener?.('transitionEnd', go);
    const fallback = setTimeout(go, settleMs);
    return () => {
      done = true;
      clearTimeout(fallback);
      if (timer) clearTimeout(timer);
      task?.cancel();
      sub?.();
    };
  }, [ready, stage, settleMs, navigation]);
  return ready;
}
