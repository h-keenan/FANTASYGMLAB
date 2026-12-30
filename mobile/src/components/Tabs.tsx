import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { haptic } from '../lib/haptic';
import { EASE, MOTION_MS, TRANSITION_MS } from '../lib/motion';
import Reanimated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import SegmentedTabBar from './SegmentedTabBar';
import { nextPanelMinHeight } from '../lib/sheetTabs';
import { createMemoryTabStore, readSavedTab, resolveTab, saveTab, tabDirection } from '../lib/sessionTab';
import type { TabIconName } from '../lib/tabIcons';
import { spacing } from '../theme';
import { swipeLock } from './swipeLock';
import { SWIPE_INDICATOR_TRAVEL, SWIPE_PANEL_HANDOFF, decideSwipe, lockSwipeAxis, swipeMayStart, swipePanelOffset, swipeProgress } from '../lib/swipeTabs';

export interface TabItem {
  key: string;
  label: string;
  glyph?: TabIconName;
  /** Small count pill beside the label. */
  count?: number;
  /** Rendered only while this tab is open (panels are lazy, so a heavy tab costs nothing until it is picked). */
  render: () => ReactNode;
}

// The last tab per surface, for the app session (module scope: survives a sheet closing and reopening).
const sessionTabs = createMemoryTabStore();

/**
 * THE tabs for a surface that has more to say than one screen (player sheet, team sheet): the shared segmented tab
 * strip (in its slim in-sheet look) over lazily rendered panels. Built on the existing control, not beside it. Adds a
 * short slide-in from the side you moved toward (instant under reduced motion) and the last tab remembered for the
 * session under `id`. Twin of web-next's Tabs.
 *
 * `useTabs` hands back the strip (`bar`) and the panel separately so a sheet can make the strip a direct child of its
 * ScrollView and pin it with `stickyHeaderIndices` (the sticky tab bar); `Tabs` is the same two pieces stacked, for
 * surfaces that do not need it. The panel keeps the tallest height it has shown as its minimum, so switching to a
 * short tab never pulls the sheet up (no layout jump).
 */
export function useTabs({ id, tabs, initial, onChange, settled = true, resetKey }: { id: string; tabs: readonly TabItem[]; initial?: string; onChange?: (key: string) => void; settled?: boolean; resetKey?: string }) {
  const keys = tabs.map((t) => t.key);
  const [active, setActive] = useState(() => resolveTab(readSavedTab(sessionTabs, id), keys, initial));
  const current = keys.includes(active) ? active : resolveTab(null, keys, initial);
  const previous = useRef(current);
  const reduceMotion = useReducedMotion();
  const slide = useRef(new Animated.Value(1)).current;
  const dir = useRef<-1 | 0 | 1>(0);
  const [minHeight, setMinHeight] = useState(0);
  // The remembered height only counts loaded content of THIS subject: a loading placeholder's height, or the previous player's or
  // team's, must not leave blank space under shorter real content.
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (lastKey.current === resetKey) return;
    lastKey.current = resetKey;
    setMinHeight(0);
  }, [resetKey]);
  useEffect(() => {
    // Loading: forget any height; the loaded content's own layout is recorded once it settles.
    if (!settled) setMinHeight(0);
  }, [settled]);

  function select(key: string) {
    dir.current = tabDirection(keys, previous.current, key);
    previous.current = key;
    setActive(key);
    saveTab(sessionTabs, id, key);
    onChange?.(key);
  }

  // Slide the new panel in: opacity + translateX only (native driver), skipped for reduced motion, the first paint and a
  // finished swipe (the panel already travelled with the finger and the hand-over below finishes it: one motion, not two).
  const viaSwipe = useRef(false);
  useEffect(() => {
    if (reduceMotion || dir.current === 0 || viaSwipe.current) {
      viaSwipe.current = false;
      slide.setValue(1);
      return;
    }
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: TRANSITION_MS.tab, easing: Easing.bezier(...EASE.emphasized), useNativeDriver: true }).start();
  }, [current, reduceMotion, slide]);

  const options = useMemo(() => tabs.map((t) => ({ key: t.key, label: t.label, glyph: t.glyph, count: t.count })), [tabs]);
  const tab = tabs.find((t) => t.key === current);
  const from = dir.current * 14;
  // Swipe left/right to change tabs (an addition: the tab buttons stay). Manual-activation pan so it only takes clearly
  // horizontal drags that did not start in a horizontal scroller (swipeLock), and leaves vertical scroll and the
  // sheet's drag-to-dismiss alone. The panel and the strip's indicator follow the finger on the UI thread, then spring.
  // `progress` (-1..1, negative = toward the next tab) drives the strip's underline 1:1 with the finger; `panelX` (px) is the
  // panel under the finger. Both are UI-thread values: nothing re-renders while a finger is down.
  const progress = useSharedValue(0);
  const panelX = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const blocked = useSharedValue(false);
  const index = keys.indexOf(current);
  const nav = useSharedValue({ i: index, n: keys.length });
  nav.value = { i: index, n: keys.length };
  const commit = (target: string) => {
    if (target === previous.current) {
      progress.value = withSpring(0);
      panelX.value = withSpring(0);
      return;
    }
    viaSwipe.current = true;
    haptic('select');
    select(target);
  };
  const keysRef = useRef(keys);
  useEffect(() => {
    keysRef.current = keys;
  });
  const pickByIndex = (i: number) => {
    const k = keysRef.current[i];
    if (k) commit(k);
  };
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .manualActivation(true)
        .onTouchesDown((e) => {
          const t = e.allTouches[0];
          if (!t) return;
          startX.value = t.absoluteX;
          startY.value = t.absoluteY;
          blocked.value = !swipeMayStart({ startX: t.absoluteX, viewportWidth: 1e9, inHorizontalScroller: swipeLock.value, edgeGuard: 0 });
        })
        .onTouchesMove((e, manager) => {
          const t = e.allTouches[0];
          if (!t || e.numberOfTouches > 1 || blocked.value || swipeLock.value) {
            manager.fail();
            return;
          }
          const axis = lockSwipeAxis(t.absoluteX - startX.value, t.absoluteY - startY.value);
          if (axis === 'horizontal') manager.activate();
          else if (axis === 'vertical') manager.fail();
        })
        .onUpdate((e) => {
          if (reduceMotion) return;
          const { i, n } = nav.value;
          progress.value = swipeProgress(e.translationX, SWIPE_INDICATOR_TRAVEL, i > 0, i < n - 1);
          panelX.value = swipePanelOffset(e.translationX, i > 0, i < n - 1);
        })
        .onEnd((e) => {
          const { i, n } = nav.value;
          const decision = decideSwipe(e.translationX, e.translationY, e.velocityX / 1000, i > 0, i < n - 1);
          if (decision === 'none') {
            progress.value = reduceMotion ? 0 : withSpring(0, { damping: 18, stiffness: 240, mass: 0.8 });
            panelX.value = reduceMotion ? 0 : withSpring(0, { damping: 18, stiffness: 240, mass: 0.8 });
            return;
          }
          // Committed: finish the move on the UI thread (underline lands on the neighbour, panel waits at the edge), then
          // switch tabs. The hand-over effect below clears both in the same frame the new tab's content appears, so
          // the underline never drifts back to the old tab while the JS thread renders the new panel.
          const sign = decision === 'next' ? -1 : 1;
          if (!reduceMotion) {
            progress.value = withTiming(sign, { duration: MOTION_MS.instant });
            panelX.value = withTiming(sign * SWIPE_PANEL_HANDOFF, { duration: MOTION_MS.instant });
          }
          runOnJS(pickByIndex)(decision === 'next' ? i + 1 : i - 1);
        })
        .onFinalize((_e, success) => {
          swipeLock.value = false;
          if (!success) {
            progress.value = withSpring(0, { damping: 18, stiffness: 240, mass: 0.8 });
            panelX.value = withSpring(0, { damping: 18, stiffness: 240, mass: 0.8 });
          }
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reduceMotion],
  );
  // Hand-over: the new tab is on screen, so the underline's offset is spent (the strip put its base on the new tab first).
  useEffect(() => {
    progress.value = 0;
    // The new content appears where the old one waited and settles to rest from there: no jump.
    panelX.value = reduceMotion ? 0 : withSpring(0, { damping: 20, stiffness: 260, mass: 0.8 });
  }, [current, progress, panelX, reduceMotion]);
  // Transform only: no opacity on the panel (a faded big layer is composited off-screen every frame).
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateX: panelX.value }] }));
  const bar = <SegmentedTabBar<string> slim scrollable options={options} active={current} onChange={select} drag={progress} />;
  const panelInner = (
    <Animated.View
      accessibilityRole="none"
      onLayout={(e: LayoutChangeEvent) => {
        // Read the event NOW: React Native recycles it (nativeEvent becomes null) and a state updater can run later, during render.
        const { height: h } = e.nativeEvent.layout;
        if (settledRef.current) setMinHeight((prev) => nextPanelMinHeight(prev, h));
      }}
      style={{
        gap: spacing.lg,
        minHeight: minHeight > 0 ? minHeight : undefined,
        opacity: slide,
        transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
      }}
    >
      {tab ? tab.render() : null}
    </Animated.View>
  );
  const panel = (
    <GestureDetector gesture={swipe}>
      <Reanimated.View style={dragStyle}>{panelInner}</Reanimated.View>
    </GestureDetector>
  );
  return { bar, panel, active: current };
}

export default function Tabs(props: { id: string; tabs: readonly TabItem[]; initial?: string; onChange?: (key: string) => void; settled?: boolean; resetKey?: string }) {
  const { bar, panel } = useTabs(props);
  return (
    <View style={{ gap: spacing.md }}>
      {bar}
      {panel}
    </View>
  );
}
