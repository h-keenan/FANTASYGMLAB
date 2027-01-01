import React, { forwardRef, useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, type PressableProps, type StyleProp, type View, type ViewStyle } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { haptic } from '../lib/haptic';
import type { HapticIntent } from '../lib/hapticCore';
import { PRESS, REDUCED_FADE_MS, SPRING, pressFeedback } from '../lib/motion';
import { pressHaptic } from '../lib/pressHaptics';
import { MIN_TARGET, minHitSlop } from '../lib/minHitSlop';
import { noteOpener } from '../lib/sheetFocus';

/**
 * THE tappable (twin of web-next's global press rule, lib/motion.ts PRESS): a drop-in for TouchableOpacity that shows the one
 * press feedback, a 3% shrink and a slight fade while held, released on lift. Under OS Reduce Motion it keeps the fade and drops
 * the shrink. Every Button, row, pill, tab and chip in the app presses through this, so they all feel the same.
 * `pressFeedback={false}` opts out only for a control that already animates itself (GM orb, AnimatedCard).
 */
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

let reducedNow = false;
let subscribed = false;
function ensureReducedMotionWatch() {
  if (subscribed) return;
  subscribed = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then((v) => {
      reducedNow = Boolean(v);
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => {
    reducedNow = Boolean(v);
  });
}

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** false: no press feedback (the control animates itself). */
  pressFeedback?: boolean;
  /** The haptic this press plays (lib/hapticCore intents). Default: a selection tick for tab / radio / switch / toggle roles, none otherwise; `false` opts out. Honors the Settings "Haptics" switch. */
  haptic?: HapticIntent | false;
}

const PressableScale = forwardRef<View, PressableScaleProps>(function PressableScale({ style, pressFeedback: feedback = true, haptic: hapticProp, disabled, onPress, onPressIn, onPressOut, onLayout, hitSlop, ...rest }, ref) {
  ensureReducedMotionWatch();
  const inner = useRef<View | null>(null);
  const setRef = useCallback(
    (node: View | null) => {
      inner.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  // Every control reaches a 44pt target: a small one grows its hit area (not its look) once its size is known.
  // Only the size of a control that is too small is kept, so rows and full-size buttons never render a second time.
  const [small, setSmall] = useState<{ w: number; h: number } | null>(null);
  const slop = small ? minHitSlop(small.w, small.h, hitSlop as never) : (hitSlop as never);
  // A control that does something is announced as a button unless the caller says what it is (a tab, a switch, a link) or hides it
  // from assistive tech (accessible={false}). A pressable with no onPress (a layout wrapper) gets no role.
  const givenRole = rest.accessibilityRole ?? rest.role;
  const defaultRole = onPress && !givenRole && rest.accessible !== false ? ('button' as const) : undefined;
  const intent = pressHaptic({ explicit: hapticProp, role: givenRole ?? defaultRole });
  // The press animates (it used to snap): a `snappy` spring to scale .97 / opacity .88 on touch down, back on release.
  // Reduce Motion: no scale and a 120ms opacity fade only (pressFeedback decides the target values).
  const progress = useSharedValue(0);
  const targetScale = useSharedValue<number>(PRESS.scale);
  const flat = StyleSheet.flatten(style) as ViewStyle | undefined;
  const baseOpacity = typeof flat?.opacity === 'number' ? flat.opacity : 1;
  const baseTransform = Array.isArray(flat?.transform) ? flat.transform : [];
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: baseOpacity * interpolate(progress.value, [0, 1], [1, PRESS.opacity]),
    transform: [...baseTransform, { scale: interpolate(progress.value, [0, 1], [1, targetScale.value]) }],
  }));
  const press = (down: boolean) => {
    const f = pressFeedback(down, reducedNow, Boolean(disabled));
    targetScale.value = f.scale === 1 ? 1 : PRESS.scale;
    if (reducedNow) progress.value = withTiming(down && !disabled ? 1 : 0, { duration: REDUCED_FADE_MS });
    else progress.value = withSpring(down && !disabled ? 1 : 0, SPRING.snappy);
  };
  return (
    <AnimatedPressable
      ref={setRef}
      disabled={disabled}
      onPress={
        onPress || intent
          ? (event) => {
              if (intent) haptic(intent);
              noteOpener(inner.current);
              onPress?.(event);
            }
          : undefined
      }
      onPressIn={(event) => {
        if (feedback) press(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (feedback) press(false);
        onPressOut?.(event);
      }}
      style={feedback ? [style, animatedStyle] : style}
      hitSlop={slop}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setSmall((prev) => {
          if (width >= MIN_TARGET && height >= MIN_TARGET) return null;
          return prev && prev.w === width && prev.h === height ? prev : { w: width, h: height };
        });
        onLayout?.(event);
      }}
      accessibilityRole={defaultRole}
      {...rest}
    />
  );
});

export default PressableScale;
