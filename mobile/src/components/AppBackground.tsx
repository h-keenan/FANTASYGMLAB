import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Ellipse, LinearGradient as SvgLinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { useEffectsPrefs } from '../lib/effectsPrefs';
import { LOOK } from '../lib/look';
import { OLED_GLOW_SCALE } from '../lib/oledBlackCopy';
import { gradients, lightGradients } from '../theme';

/**
 * The app's single ambient page background, mounted ONCE at the navigation
 * root (RootNavigator) behind every screen: the native port of web-next's
 * `.app-background-field` + `.app-background-sweep` (globals.css), which
 * paint the same drifting diagonal field lines and a slow light sweep
 * behind every web page.
 *
 * Layers, back to front: the navy/ice wash + accent bloom (previously
 * painted per screen by GridBackground), the field lines, the sweep.
 *
 * Cost: the line pattern is a static SVG drawn once; only two native-thread
 * transforms are animated (field translateX, sweep translateX), so there is
 * no JS work per frame. Fully static when the OS asks for reduced motion.
 * Line/sweep colors mirror web: white in dark mode, dark ink in light mode.
 */

// CSS: repeating-linear-gradient(112deg, ... 3px line every 96px, 1.5px every 24px).
const ANGLE = (112 * Math.PI) / 180;
const SIN = Math.sin(ANGLE);
const SHEAR = Math.abs(Math.cos(ANGLE)) / SIN; // horizontal run per px of height
const MAJOR_PERIOD = 96 / SIN; // horizontal distance between major lines
const MINOR_PERIOD = 24 / SIN; // divides MAJOR_PERIOD exactly (x4), so one loop is seamless

// Web shifts the field 480px per 14s (~34px/s); one horizontal period per
// loop keeps that speed.
const DRIFT_PERIOD_MS = Math.round((MAJOR_PERIOD / 480) * 14000);
const SWEEP_MS = 9000; // web: 9s ease-in-out infinite

function linePath(periodPx: number, width: number, height: number): string {
  const shear = SHEAR * height;
  let d = '';
  for (let x = -shear - periodPx; x <= width + periodPx * 2; x += periodPx) {
    d += `M${x.toFixed(1)} ${height} L${(x + shear).toFixed(1)} 0 `;
  }
  return d;
}

const CYAN = '#22d3ee';
const INDIGO = '#8b93ff';
// Light-mode aurora hues mirror web (rgba(0,170,205) / rgba(110,100,240)).
const CYAN_LIGHT = '#00aacd';
const INDIGO_LIGHT = '#6e64f0';
const AURORA = [
  { id: 'auroraTopA', color: CYAN, cx: 0.28, cy: 0.12, rx: 0.62, ry: 0.28, dark: 0.3, light: 0.3 },
  { id: 'auroraTopB', color: INDIGO, cx: 0.78, cy: 0.1, rx: 0.6, ry: 0.26, dark: 0.3, light: 0.3 },
  { id: 'auroraMid', color: INDIGO, cx: 0.2, cy: 0.52, rx: 0.5, ry: 0.14, dark: 0.16, light: 0.16 },
  { id: 'auroraLowA', color: CYAN, cx: 0.72, cy: 0.92, rx: 0.62, ry: 0.22, dark: 0.22, light: 0.24 },
  { id: 'auroraLowB', color: INDIGO, cx: 0.2, cy: 0.96, rx: 0.5, ry: 0.2, dark: 0.22, light: 0.24 },
] as const;

/**
 * THE one ambient page background (twin: web-next/src/components/AppBackground.tsx). Plain while lib/look.ts says `background: 'plain'`
 * (the "Apple dark" look): it renders nothing and the screen shows the flat `colors.background`. `'ambient'` brings the animation below back.
 */
export default function AppBackground() {
  return LOOK.background === 'ambient' ? <AmbientBackground /> : null;
}

function AmbientBackground() {
  const { isDark } = useThemeMode();
  // OLED black: dark only (Day ignores it); the base is already #000, so this just dims the glow, lines and sweep.
  const { oledBlack } = useEffectsPrefs();
  const glow = isDark && oledBlack ? OLED_GLOW_SCALE : 1;
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  const drift = useSharedValue(0);
  const sweep = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(drift);
      cancelAnimation(sweep);
      drift.value = 0;
      sweep.value = 0.35;
      return;
    }
    drift.value = 0;
    drift.value = withRepeat(withTiming(1, { duration: DRIFT_PERIOD_MS, easing: Easing.linear }), -1, false);
    sweep.value = 0;
    sweep.value = withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.ease) }), -1, false);
    return () => {
      cancelAnimation(drift);
      cancelAnimation(sweep);
    };
  }, [reduceMotion, drift, sweep]);

  const sweepWidth = width * 0.34;
  const fieldStyle = useAnimatedStyle(() => ({ transform: [{ translateX: drift.value * MAJOR_PERIOD }] }));
  const sweepStyle = useAnimatedStyle(() => ({
    // web: translateX(-60%) -> translateX(160%) of its own width, rotated 18deg.
    transform: [{ translateX: (-0.6 + 2.2 * sweep.value) * sweepWidth }, { rotate: '18deg' }],
  }));

  const wash = isDark ? gradients.hero : lightGradients.headerWash;
  // Light mirrors web: field lines in blue-grey ink (16,40,70), sweep a white sheen (same speeds and motion as dark).
  const ink = isDark ? '255,255,255' : '16,40,70';
  const sweepInk = '255,255,255';
  const majorOpacity = isDark ? 0.1 : 0.1;
  const minorOpacity = isDark ? 0.035 : 0.04;
  const fieldOpacity = (isDark ? 0.4 : 0.7) * glow;
  const peak = (isDark ? 0.1 : 0.45) * glow;
  const edge = (isDark ? 0.05 : 0.18) * glow;

  const majorD = useMemo(() => linePath(MAJOR_PERIOD, width, height), [width, height]);
  const minorD = useMemo(() => linePath(MINOR_PERIOD, width, height), [width, height]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgLinearGradient id="appWash" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={wash[0]} stopOpacity={1} />
            <Stop offset="1" stopColor={wash[1]} stopOpacity={1} />
          </SvgLinearGradient>
          <RadialGradient id="appBloom" cx="0.5" cy="0" r="0.65">
            <Stop offset="0" stopColor={isDark ? '#ffffff' : '#101820'} stopOpacity={isDark ? 0.05 * glow : 0.03} />
            <Stop offset="1" stopColor={isDark ? '#ffffff' : '#101820'} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#appWash)" />
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#appBloom)" />
        {/* 2026-12-03 glass tune: the approved mockups' soft cyan/indigo aurora (top, mid, lower), static and cheap (no
            blur filter, no per-frame work). Peaks are lower than web (0.30 vs 0.36-0.40) because native cards have no
            backdrop blur; AA over these peaks is asserted in lib/glass.test.ts. */}
        {AURORA.map((a, i) => (
          <React.Fragment key={a.id}>
            <Defs>
              <RadialGradient id={a.id} cx="0.5" cy="0.5" r="0.5">
                <Stop offset="0" stopColor={isDark ? a.color : a.color === CYAN ? CYAN_LIGHT : INDIGO_LIGHT} stopOpacity={isDark ? a.dark * glow : a.light} />
                <Stop offset="1" stopColor={isDark ? a.color : a.color === CYAN ? CYAN_LIGHT : INDIGO_LIGHT} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Ellipse cx={a.cx * width} cy={a.cy * height} rx={a.rx * width} ry={a.ry * height} fill={`url(#${a.id})`} />
          </React.Fragment>
        ))}
      </Svg>

      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fieldOpacity }, fieldStyle]} renderToHardwareTextureAndroid>
        <Svg width={width + MAJOR_PERIOD} height={height}>
          <Path d={minorD} stroke={`rgba(${ink},${minorOpacity})`} strokeWidth={1.5} />
          <Path d={majorD} stroke={`rgba(${ink},${majorOpacity})`} strokeWidth={3} />
        </Svg>
      </Animated.View>

      <Animated.View
        style={[{ position: 'absolute', top: -0.2 * height, left: 0, width: sweepWidth, height: height * 1.4 }, sweepStyle]}
        renderToHardwareTextureAndroid
      >
        <LinearGradient
          style={StyleSheet.absoluteFill}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          colors={[
            `rgba(${sweepInk},0)`,
            `rgba(${sweepInk},${edge})`,
            `rgba(${sweepInk},${peak})`,
            `rgba(${sweepInk},${edge})`,
            `rgba(${sweepInk},0)`,
          ]}
          locations={[0, 0.45, 0.5, 0.55, 1]}
        />
      </Animated.View>
    </View>
  );
}
