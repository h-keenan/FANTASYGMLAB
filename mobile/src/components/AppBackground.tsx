import React, { useContext, useEffect, useMemo, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { BACKDROP, FIELD_DRIFT, FIELD_FINE_PERIOD, FIELD_PERIOD, fieldLinePath } from '../lib/appBackdrop';
import { LOOK } from '../lib/look';

/**
 * THE page background, behind every screen (each screen mounts one, navigation/screens.tsx). It is the website's own background:
 * the plain base colour, a soft cyan and violet aurora (radial gradients, so no blur filter and no photo), the thin leaning field
 * lines and the slow light sweep. It MOVES like the website's: the aurora drifts, the lines slide one period (seamless), the sweep
 * crosses. Cost: three transform-only layers driven on the UI thread by Reanimated shared values, so nothing re-renders while it
 * runs. It stops while the app is not active or this screen is not the focused one (the tabs stay mounted), and it stays still under
 * OS Reduce Motion. Recipe and timing numbers live in lib/appBackdrop.ts. lib/look.ts `background: "plain"` leaves only the base colour.
 */
export default function AppBackground() {
  const { isDark } = useThemeMode();
  if (LOOK.background !== 'ambient') return null;
  return <Backdrop dark={isDark} />;
}

/** True while the app is in the foreground AND the screen this is drawn in is the focused one (always true outside a navigator: the sign-in stack). */
function useBackdropLive(): boolean {
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => (navigation ? navigation.isFocused() : true));
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!navigation) return undefined;
    setFocused(navigation.isFocused());
    const on = navigation.addListener('focus', () => setFocused(true));
    const off = navigation.addListener('blur', () => setFocused(false));
    return () => {
      on();
      off();
    };
  }, [navigation]);
  return active && focused;
}

function Backdrop({ dark }: { dark: boolean }) {
  const { width, height } = useWindowDimensions();
  const recipe = dark ? BACKDROP.dark : BACKDROP.light;
  const coarse = useMemo(() => fieldLinePath(width, height, FIELD_PERIOD), [width, height]);
  const fine = useMemo(() => fieldLinePath(width, height, FIELD_FINE_PERIOD), [width, height]);
  const hidden = { pointerEvents: 'none' as const, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };

  const reduced = useReducedMotion();
  const live = useBackdropLive() && !reduced;
  const aurora = useSharedValue(0); // 0..1..0, eased
  const field = useSharedValue(0); // 0..1, linear, one line period
  const sweep = useSharedValue(0); // 0..1, eased
  useEffect(() => {
    if (!live) {
      cancelAnimation(aurora);
      cancelAnimation(field);
      cancelAnimation(sweep);
      return undefined;
    }
    // Resume from where each layer stopped (a tab regaining focus must not snap back to the start): the first leg runs the REST of the
    // lap from the current value, then the loop continues. The field's lap end (1) and start (0) are the same picture (one line period).
    aurora.value = withRepeat(withTiming(1, { duration: FIELD_DRIFT.auroraMs, easing: Easing.inOut(Easing.ease) }), -1, true);
    const f = field.value;
    field.value = withSequence(
      withTiming(1, { duration: Math.max(1, (1 - f) * FIELD_DRIFT.fieldMs), easing: Easing.linear }),
      withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: FIELD_DRIFT.fieldMs, easing: Easing.linear })), -1, false),
    );
    const w = sweep.value;
    sweep.value = withSequence(
      withTiming(1, { duration: Math.max(1, (1 - w) * FIELD_DRIFT.sweepMs), easing: Easing.inOut(Easing.ease) }),
      withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: FIELD_DRIFT.sweepMs, easing: Easing.inOut(Easing.ease) })), -1, false),
    );
    return () => {
      cancelAnimation(aurora);
      cancelAnimation(field);
      cancelAnimation(sweep);
    };
  }, [live, aurora, field, sweep]);

  const auroraStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (-0.04 + 0.08 * aurora.value) * width }, { translateY: (-0.02 + 0.05 * aurora.value) * height }, { scale: 1 + 0.08 * aurora.value }],
  }));
  const fieldStyle = useAnimatedStyle(() => ({ transform: [{ translateX: field.value * FIELD_PERIOD }] }));
  const sweepW = width * 0.34;
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (-0.6 + 2.2 * sweep.value) * width }, { rotate: '18deg' }],
  }));
  const padX = width * 0.08;
  const padY = height * 0.08;
  const sweepColor = dark ? '255,255,255' : '16,40,70';

  return (
    <View {...hidden} style={[StyleSheet.absoluteFill, { backgroundColor: recipe.base }]} testID="app-background">
      <Animated.View style={[StyleSheet.absoluteFill, auroraStyle]} renderToHardwareTextureAndroid>
        {/* Drawn wider than the screen: the layer drifts, so a screen-sized picture would leave a bare strip at the edges. */}
        <Svg width={width + 2 * padX} height={height + 2 * padY} viewBox={`${-padX} ${-padY} ${width + 2 * padX} ${height + 2 * padY}`} style={{ position: 'absolute', left: -padX, top: -padY }}>
          <Defs>
            {recipe.aurora.map((b, i) => (
              <RadialGradient key={i} id={`a${i}`} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
                <Stop offset="0" stopColor={b.color} stopOpacity={b.alpha} />
                <Stop offset="0.7" stopColor={b.color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {recipe.aurora.map((b, i) => (
            <Ellipse key={i} cx={b.cx * width} cy={b.cy * height} rx={b.rx * width * 1.43} ry={b.ry * height * 1.43} fill={`url(#a${i})`} />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: recipe.fieldOpacity }, fieldStyle]} renderToHardwareTextureAndroid>
        <Svg width={width + FIELD_PERIOD} height={height} viewBox={`${-FIELD_PERIOD} 0 ${width + FIELD_PERIOD} ${height}`} style={{ position: 'absolute', left: -FIELD_PERIOD, top: 0 }}>
          <Path d={fine} stroke={recipe.fineColor} strokeOpacity={recipe.fineAlpha} strokeWidth={1.5} />
          <Path d={coarse} stroke={recipe.lineColor} strokeOpacity={recipe.lineAlpha} strokeWidth={3} />
        </Svg>
      </Animated.View>
      {reduced ? null : (
        <Animated.View style={[{ position: 'absolute', top: -0.2 * height, left: 0, width: sweepW, height: height * 1.4 }, sweepStyle]}>
          <LinearGradient
            colors={[`rgba(${sweepColor},0)`, `rgba(${sweepColor},0.02)`, `rgba(${sweepColor},${dark ? 0.06 : 0.05})`, `rgba(${sweepColor},0.02)`, `rgba(${sweepColor},0)`]}
            locations={[0, 0.45, 0.5, 0.55, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
}
