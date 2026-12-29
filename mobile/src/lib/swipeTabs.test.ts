// Run with: node --experimental-strip-types --test src/lib/swipeTabs.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { decideSwipe, lockSwipeAxis, swipeMayStart, swipeProgress, swipeTargetKey } from './swipeTabs.ts';

const start = { startX: 200, viewportWidth: 390, inHorizontalScroller: false, edgeGuard: 0 };

test('swipeMayStart: scroller blocks, edge guard only when set', () => {
  assert.equal(swipeMayStart(start), true);
  assert.equal(swipeMayStart({ ...start, inHorizontalScroller: true }), false);
  assert.equal(swipeMayStart({ ...start, startX: 4 }), true);
  assert.equal(swipeMayStart({ ...start, startX: 4, edgeGuard: 20 }), false);
});

test('lockSwipeAxis', () => {
  assert.equal(lockSwipeAxis(6, 4), 'undecided');
  assert.equal(lockSwipeAxis(-40, 10), 'horizontal');
  assert.equal(lockSwipeAxis(8, 30), 'vertical');
  assert.equal(lockSwipeAxis(30, 25), 'undecided');
});

test('decideSwipe', () => {
  assert.equal(decideSwipe(-80, 5, 0, true, true), 'next');
  assert.equal(decideSwipe(80, 5, 0, true, true), 'prev');
  assert.equal(decideSwipe(-30, 2, 0.1, true, true), 'none');
  assert.equal(decideSwipe(-30, 2, -0.8, true, true), 'next');
  assert.equal(decideSwipe(-80, 70, -1, true, true), 'none');
  assert.equal(decideSwipe(-80, 0, 0, true, false), 'none');
  assert.equal(decideSwipe(80, 0, 0, false, true), 'none');
});

test('swipeProgress', () => {
  assert.equal(swipeProgress(-195, 390, true, true), -0.5);
  assert.equal(swipeProgress(-900, 390, true, true), -1);
  assert.ok(Math.abs(swipeProgress(-390, 390, true, false) + 1 / 3) < 1e-9);
  assert.equal(swipeProgress(10, 0, true, true), 0);
});

test('swipeTargetKey', () => {
  const keys = ['a', 'b', 'c'];
  assert.equal(swipeTargetKey(keys, 'b', 'next'), 'c');
  assert.equal(swipeTargetKey(keys, 'b', 'prev'), 'a');
  assert.equal(swipeTargetKey(keys, 'c', 'next'), 'c');
  assert.equal(swipeTargetKey(keys, 'b', 'none'), 'b');
});

// Tabs.tsx calls these from gesture callbacks that run on the UI thread. A function without the 'worklet' directive
// throws there and aborts the whole app on the first touch inside a tab panel (seen in the simulator on the player quick view).
test('every function the tab swipe gesture calls is a worklet', () => {
  for (const fn of [swipeMayStart, lockSwipeAxis, decideSwipe, swipeProgress]) {
    assert.match(fn.toString(), /['"]worklet['"]/, `${fn.name} must start with 'worklet'`);
  }
});

// The quick view's jitter: the underline moved on a different clock than the panel and drifted back while the new tab rendered.
import { SWIPE_INDICATOR_TRAVEL, SWIPE_PANEL_MAX, swipePanelOffset } from './swipeTabs.ts';
import { readFileSync } from 'node:fs';

test('the panel is under the finger 1:1, clamped, and rubber-bands with no neighbour', () => {
  assert.equal(swipePanelOffset(-40, true, true), -40);
  assert.equal(swipePanelOffset(-500, true, true), -SWIPE_PANEL_MAX);
  assert.equal(swipePanelOffset(60, false, true), 20);
  assert.equal(swipePanelOffset(-60, true, false), -20);
});

test('the underline reaches the neighbour at the indicator travel and tracks linearly before it', () => {
  assert.equal(swipeProgress(-SWIPE_INDICATOR_TRAVEL, SWIPE_INDICATOR_TRAVEL, true, true), -1);
  assert.equal(swipeProgress(-SWIPE_INDICATOR_TRAVEL / 2, SWIPE_INDICATOR_TRAVEL, true, true), -0.5);
});

test('tabs: no opacity on the dragged panel, a committed swipe holds on the UI thread until the new tab is on screen', () => {
  const tabs = readFileSync('src/components/Tabs.tsx', 'utf8');
  const style = tabs.match(/const dragStyle = useAnimatedStyle\(.*\);/)?.[0] ?? '';
  assert.match(style, /translateX: panelX\.value/);
  assert.doesNotMatch(style, /opacity/);
  assert.match(tabs, /progress\.value = withTiming\(sign/);
  assert.match(tabs, /viaSwipe\.current = true/); // the JS slide-in is skipped after a swipe: one motion, not two
  const bar = readFileSync('src/components/SegmentedTabBar.tsx', 'utf8');
  assert.doesNotMatch(bar, /import \{[^}]*\bAnimated\b[^}]*\} from 'react-native';/);
  assert.match(bar, /const handedOver = drag != null && drag\.value !== 0/); // the base lands where the drag drew it
  assert.match(bar, /slideX\.value = withTiming/); // the underline's own slide is on the UI thread
});
