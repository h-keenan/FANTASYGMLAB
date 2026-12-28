import React, { useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { cancelAnimation, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useThemeMode } from '../../context/ThemeModeContext';

import { forgetZoomedRoute, takeZoom, zoomRect, zoomX } from '../../lib/zoom';
import { ZOOM_REDUCED_FADE_MS, ZOOM_SPRING, zoomFrame, type ZoomRect } from '../../lib/zoomMath';
import { useMotion } from '../../lib/useMotion';

/**
 * Wraps an EXISTING screen so that, when it was opened by tapping a window on The Desk, it zooms out of that window, and Back
 * zooms into the same window before the screen leaves. Opened any other way it is untouched (no wrapper layer is added, no
 * listener intercepts Back). The page itself is not changed: it renders inside this one animated layer.
 *
 * Interruptible: both directions are springs on one shared value, so a Back during the opening simply reverses from where it is.
 * Reduce Motion: no movement, only a short crossfade.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- wraps screens with different param lists
export function withZoom(Screen: React.ComponentType<any>): React.ComponentType<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function ZoomScreen(props: any) {
    const key: string = props.route?.key ?? '';
    const rect = useRef<ZoomRect | null | undefined>(undefined);
    if (rect.current === undefined) rect.current = takeZoom(key);
    if (!rect.current) return <Screen {...props} />;
    return <ZoomLayer routeKey={key} rect={rect.current} navigation={props.navigation}><Screen {...props} /></ZoomLayer>;
  }
  ZoomScreen.displayName = `Zoom(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return ZoomScreen;
}

function ZoomLayer({ routeKey, rect, navigation, children }: { routeKey: string; rect: ZoomRect; navigation: any; children: React.ReactNode }) {
  const { width: W, height: H } = useWindowDimensions();
  const { reduced } = useMotion();
  const { colors } = useThemeMode();
  const x = useSharedValue(0);
  const closing = useRef(false);

  useEffect(() => {
    zoomRect.value = rect;
    if (reduced) {
      x.value = withTiming(1, { duration: ZOOM_REDUCED_FADE_MS });
      zoomX.value = 0;
    } else {
      x.value = withSpring(1, ZOOM_SPRING);
    }
    return () => {
      cancelAnimation(x);
      zoomX.value = 0;
      forgetZoomedRoute(routeKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount: the opening
  }, []);

  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e: { preventDefault: () => void; data: { action: unknown } }) => {
      if (closing.current) return;
      e.preventDefault();
      closing.current = true;
      const leave = () => navigation.dispatch(e.data.action);
      if (reduced) {
        x.value = withTiming(0, { duration: ZOOM_REDUCED_FADE_MS }, (done) => done && runOnJS(leave)());
      } else {
        x.value = withSpring(0, ZOOM_SPRING, (done) => done && runOnJS(leave)());
      }
    });
    return sub;
  }, [navigation, reduced, x]);

  // The Desk layer behind reads zoomX: mirror this page's progress into it (not under Reduce Motion).
  useAnimatedReaction(
    () => x.value,
    (v) => {
      if (!reduced) zoomX.value = v;
    },
  );

  const style = useAnimatedStyle(() => {
    if (reduced) return { opacity: x.value };
    const f = zoomFrame(x.value, rect, W, H);
    return {
      opacity: 1,
      borderRadius: f.radius,
      transform: [{ translateX: f.pageTx }, { translateY: f.pageTy }, { scaleX: f.pageScaleX }, { scaleY: f.pageScaleY }],
    };
  });
  // Page content fades in from x = 0.28 (inside the scaled layer, so the window frame itself stays solid).
  const content = useAnimatedStyle(() => (reduced ? { opacity: 1 } : { opacity: zoomFrame(x.value, rect, W, H).pageOpacity }));

  // The window's own face while the page is still fading in: a solid surface that gives way to the page.
  const face = useAnimatedStyle(() => (reduced ? { opacity: 0 } : { opacity: 1 - zoomFrame(x.value, rect, W, H).pageOpacity }));

  return (
    <Animated.View style={[styles.layer, style]} testID="zoom-page">
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }, face]} />
      <Animated.View style={[styles.layer, content]}>{children}</Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1, overflow: 'hidden' },
});
