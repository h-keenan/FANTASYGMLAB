import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { EASE } from '../lib/motion';
import {
  dropPresenceEntry,
  mergePresenceEntries,
  presenceFrame,
  shouldAnimatePresenceList,
  type PresenceEntry,
  type PresencePhase,
  type PresenceVariant,
} from '../lib/presence';
import { collapseBox } from '../lib/collapseBox';
import { usePresence } from '../lib/usePresence';

/**
 * THE appear / disappear primitive (twin of web-next's components/ui/Presence.tsx; docs/ui-patterns.md "Presence").
 * Anything that shows or hides (a toast, a banner, an expander body, a list row, a swapped body) goes through this
 * instead of `cond && <X />`, so nothing pops. It mounts on `show`, animates in, and on hide animates out and only then
 * unmounts, keeping the last children on screen while it leaves. Opacity, transform and (variant 'collapse') a measured
 * height only; 120-300ms (lib/presence.ts); with OS Reduce Motion it simply appears and disappears.
 *
 * Variants: 'fade', 'rise' (+ a short lift: toasts, banners), 'pop' (+ a small scale), 'collapse' (measured height + opacity:
 * expander bodies, list rows). `appear` animates in when already shown on first render.
 */
export function Presence({
  show,
  variant = 'fade',
  appear = false,
  enterMs,
  exitMs,
  onExited,
  style,
  testID,
  children,
}: {
  show: boolean;
  variant?: PresenceVariant;
  appear?: boolean;
  enterMs?: number;
  exitMs?: number;
  onExited?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}) {
  const state = usePresence(show, { enterMs, exitMs, appear, onExited });
  const { phase } = state;
  // Keep the last shown children so the exit has something to play on after the caller stops rendering them.
  const [kept, setKept] = useState<ReactNode>(children);
  if (show && kept !== children) setKept(children);

  if (!state.mounted) return null;
  return (
    <PresenceBody phase={phase} enterMs={state.enterMs} exitMs={state.exitMs} variant={variant} style={style} testID={testID}>
      {show ? children : kept}
    </PresenceBody>
  );
}

/** The mounted half of Presence. Its shared values are created with the content, so they always start from the phase it mounts in. */
function PresenceBody({
  phase,
  enterMs,
  exitMs,
  variant,
  style,
  testID,
  children,
}: {
  phase: PresencePhase;
  enterMs: number;
  exitMs: number;
  variant: PresenceVariant;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}) {
  const collapse = variant === 'collapse';
  // `shown`: opacity and transform. `open`: the measured height, collapse only. Both run on the UI thread (Reanimated).
  const shown = useSharedValue(phase === 'entered' ? 1 : 0);
  const open = useSharedValue(phase === 'entered' ? 1 : 0);
  const [measured, setMeasured] = useState<number | null>(null);
  const measuredSV = useSharedValue(0);
  const { translateY: hiddenY, scale: hiddenScale } = presenceFrame(variant, false);
  useEffect(() => {
    measuredSV.value = measured ?? 0;
  }, [measured, measuredSV]);

  // Where the running animation is heading. An enter that started late (it waits for the measurement) may still be on its way when the
  // settle timer reports 'entered': it is left to finish instead of being cut short.
  const heading = useRef<number>(phase === 'entered' ? 1 : 0);
  useEffect(() => {
    // A collapse cannot enter before its body has been measured.
    if (phase === 'entering' && collapse && measured === null) return;
    const to = phase === 'entering' || phase === 'entered' ? 1 : 0;
    if (heading.current === to) return;
    heading.current = to;
    if (phase !== 'entering' && phase !== 'exiting') {
      shown.value = to;
      open.value = to;
      return;
    }
    const curve = to === 1 ? EASE.out : EASE.in;
    const config = { duration: to === 1 ? enterMs : exitMs, easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]) };
    shown.value = withTiming(to, config);
    open.value = withTiming(to, config);
  }, [phase, measured, collapse, shown, open, enterMs, exitMs]);

  const bodyStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: hiddenY * (1 - shown.value) }, { scale: hiddenScale + (1 - hiddenScale) * shown.value }],
  }));
  // Always attached, and 'auto' in so many words once open (lib/collapseBox.ts): Reanimated keeps applying the last height of a
  // style that was taken off, so a body whose style is dropped at rest stays stuck at whatever height it had reached.
  const boxStyle = useAnimatedStyle(() => collapseBox(open.value, measuredSV.value));

  const pointerEvents = phase === 'exiting' ? 'none' : 'auto';
  const body = <Animated.View style={bodyStyle}>{children}</Animated.View>;
  if (!collapse) {
    return (
      <View style={style} testID={testID} pointerEvents={pointerEvents}>
        {body}
      </View>
    );
  }
  return (
    <Animated.View style={[style, boxStyle]} testID={testID} pointerEvents={pointerEvents}>
      <View onLayout={(event) => setMeasured(Math.round(event.nativeEvent.layout.height))}>{body}</View>
    </Animated.View>
  );
}

/** An expander body: `<Collapse open={open}>…</Collapse>` replaces `{open ? <View>…</View> : null}`. Height + opacity, measured. */
export function Collapse({ open, appear = false, style, testID, children }: { open: boolean; appear?: boolean; style?: StyleProp<ViewStyle>; testID?: string; children?: ReactNode }) {
  return (
    <Presence show={open} variant="collapse" appear={appear} style={style} testID={testID}>
      {children}
    </Presence>
  );
}

/**
 * Rows that are added and removed: a row leaving plays its exit in the place it was, then goes; a new row enters. Lists
 * longer than 24 rows do not animate. `render` gets the item and its index among the CURRENT items.
 */
export function PresenceList<T>({
  items,
  getKey,
  render,
  variant = 'collapse',
  appear = false,
  rowStyle,
}: {
  items: readonly T[];
  getKey: (item: T) => string;
  render: (item: T, index: number) => ReactNode;
  variant?: PresenceVariant;
  appear?: boolean;
  rowStyle?: StyleProp<ViewStyle>;
}) {
  const [entries, setEntries] = useState<PresenceEntry<T>[]>(() => items.map((item) => ({ key: getKey(item), item, present: true })));
  // Rows that were there on first render are simply there; a row added later enters.
  const [initialKeys] = useState(() => new Set(items.map(getKey)));
  const animate = shouldAnimatePresenceList(items.length);
  const merged = mergePresenceEntries(entries, items, getKey);
  const same = merged.length === entries.length && merged.every((m, i) => m.key === entries[i].key && m.present === entries[i].present && m.item === entries[i].item);
  if (!same) setEntries(animate ? merged : merged.filter((m) => m.present));
  const visible = animate ? merged : merged.filter((m) => m.present);
  const presentKeys = visible.filter((entry) => entry.present).map((entry) => entry.key);
  return (
    <>
      {visible.map((entry) => {
        return (
          <Presence
            key={entry.key}
            show={entry.present}
            variant={variant}
            appear={appear || !initialKeys.has(entry.key)}
            style={rowStyle}
            onExited={() => setEntries((prev) => dropPresenceEntry(prev, entry.key))}
          >
            {render(entry.item, Math.max(0, presentKeys.indexOf(entry.key)))}
          </Presence>
        );
      })}
    </>
  );
}

/**
 * A body that is replaced when `swapKey` changes (a sheet's tab content, a stepper's page): the old one fades out, then the
 * new one rises in, instead of one frame swapping them. Same key = it just re-renders. Reduce Motion: an instant swap.
 */
export function PresenceSwap({ swapKey, children, style }: { swapKey: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [shown, setShown] = useState<{ key: string; node: ReactNode }>({ key: swapKey, node: children });
  if (shown.key === swapKey && shown.node !== children) setShown({ key: swapKey, node: children });
  const incoming = shown.key !== swapKey;
  return (
    <Presence
      show={!incoming}
      variant="rise"
      style={style}
      onExited={() => {
        // The old body has left: bring the new one in.
        setShown({ key: swapKey, node: children });
      }}
    >
      {shown.node}
    </Presence>
  );
}

export default Presence;
