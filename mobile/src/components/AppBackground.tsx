import React, { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { BACKDROP, FIELD_DRIFT_MS, FIELD_FINE_PERIOD, FIELD_PERIOD, fieldLinePath } from '../lib/appBackdrop';
import { LOOK } from '../lib/look';

/**
 * THE page background, behind every screen (mounted once by RootNavigator). It is the website's own background, drawn sharp:
 * the plain base colour, a soft cyan and violet aurora (radial gradients, so no blur filter and no photo) and the thin leaning
 * field lines that drift one stripe at a time. Static vector art drawn once; the drift is a single transform on the native
 * driver, and with Reduce Motion on nothing moves at all. Recipe numbers live in lib/appBackdrop.ts (dark and light each have their
 * own). lib/look.ts `background: "plain"` leaves only the base colour (RootNavigator paints it).
 */
export default function AppBackground() {
  const { isDark } = useThemeMode();
  if (LOOK.background !== 'ambient') return null;
  return <Backdrop dark={isDark} />;
}

function Backdrop({ dark }: { dark: boolean }) {
  const { width, height } = useWindowDimensions();
  const recipe = dark ? BACKDROP.dark : BACKDROP.light;
  const reduceMotion = useReducedMotion();
  const drift = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) {
      drift.value = 0;
      return;
    }
    drift.value = withRepeat(withTiming(1, { duration: FIELD_DRIFT_MS, easing: Easing.linear }), -1, false);
  }, [reduceMotion, drift]);
  const driftStyle = useAnimatedStyle(() => ({ transform: [{ translateX: drift.value * FIELD_PERIOD }] }));
  const coarse = useMemo(() => fieldLinePath(width, height, FIELD_PERIOD), [width, height]);
  const fine = useMemo(() => fieldLinePath(width, height, FIELD_FINE_PERIOD), [width, height]);
  const hidden = { pointerEvents: 'none' as const, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  return (
    <View {...hidden} style={[StyleSheet.absoluteFill, { backgroundColor: recipe.base }]} testID="app-background">
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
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
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: recipe.fieldOpacity }, driftStyle]}>
        <Svg width={width} height={height}>
          <Path d={fine} stroke={recipe.fineColor} strokeOpacity={recipe.fineAlpha} strokeWidth={1.5} />
          <Path d={coarse} stroke={recipe.lineColor} strokeOpacity={recipe.lineAlpha} strokeWidth={3} />
        </Svg>
      </Animated.View>
    </View>
  );
}
