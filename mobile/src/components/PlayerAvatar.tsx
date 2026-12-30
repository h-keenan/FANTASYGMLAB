import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import Animated, { cancelAnimation, Easing, makeMutable, useAnimatedStyle, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import AppText from './AppText';
import TeamHelmet from './TeamHelmet';
import type { ThemeColors } from '../theme';
import { useMotion } from '../lib/useMotion';
import { IMAGE_FADE_MS, REDUCED_FADE_MS } from '../lib/motion';
import { pickAvatarSource } from '../lib/avatarFallback';
import { positionBadgeColors, positionColor } from '../theme';
import { photoPx } from '../lib/playerAnatomy';
import { resolvePlayerTier, tierGlowIntensity, type TierGlowIntensity } from '../lib/playerTier';

// coridian_, 2026-10-19 (queued cosmetic, lowest priority): "an effect
// around the prestige ring ... kind of a glowing effect, kind of a fire
// effect ... different for different tiers. Obviously lower tiers don't
// need one." RN has no cross-platform blurred box-shadow (iOS shadowRadius
// only, Android ignores it), so the "glow" is a soft halo View behind the
// avatar instead — a larger, low-opacity circle in the tier's own ring
// color that pulses opacity, same `withRepeat`/`withTiming` technique
// SkeletonBlock already uses. Bigger/brighter/faster for a higher tier.
export const GLOW_STYLE_BY_INTENSITY: Record<Exclude<TierGlowIntensity, null>, { spread: number; peakOpacity: number; durationMs: number }> = {
  strong: { spread: 7, peakOpacity: 0.55, durationMs: 900 },
  medium: { spread: 5, peakOpacity: 0.4, durationMs: 1200 },
  subtle: { spread: 3, peakOpacity: 0.28, durationMs: 1500 },
};

/** How far the halo reaches past the photo, as a share of its size, and how bright it is: a better player glows wider and brighter. */
const HALO: Record<Exclude<TierGlowIntensity, null>, { reach: number; opacity: number }> = {
  strong: { reach: 0.3, opacity: 0.95 },
  medium: { reach: 0.22, opacity: 0.75 },
  subtle: { reach: 0.15, opacity: 0.55 },
};

/**
 * The prestige halo (coridian_, 2026-12-28: "redo the glow around player PFPs that indicate their prestige"): the colour is the
 * player's VALUE level (the ring keeps his position colour), brightest at the photo's edge and fading to nothing, with no visible rim.
 */
const sharedPulses = new Map<number, { sv: SharedValue<number>; users: number }>();
/** The one shared halo pulse for a speed: started by the first halo that needs it, stopped when the last one goes. */
function useSharedPulse(periodMs: number, ambient: boolean): SharedValue<number> {
  const entry = React.useMemo(() => {
    let e = sharedPulses.get(periodMs);
    if (!e) {
      e = { sv: makeMutable(0.5), users: 0 };
      sharedPulses.set(periodMs, e);
    }
    return e;
  }, [periodMs]);
  useEffect(() => {
    if (!ambient) return undefined;
    entry.users += 1;
    if (entry.users === 1) {
      entry.sv.value = 0;
      entry.sv.value = withRepeat(withTiming(1, { duration: periodMs, easing: Easing.inOut(Easing.ease) }), -1, true);
    }
    return () => {
      entry.users -= 1;
      if (entry.users === 0) {
        cancelAnimation(entry.sv);
        entry.sv.value = 0.5;
      }
    };
  }, [entry, periodMs, ambient]);
  return entry.sv;
}

function PrestigeGlowBase({ size, color, intensity }: { size: number; color: string; intensity: Exclude<TierGlowIntensity, null> }) {
  // List-row photos sit close together, so their halo stays tight and soft; the big photos get the full one.
  const small = size < 72;
  const reach = HALO[intensity].reach * (small ? 0.6 : 1);
  const opacity = HALO[intensity].opacity * (small ? 0.7 : 1);
  const { durationMs } = GLOW_STYLE_BY_INTENSITY[intensity];
  const gradientId = React.useId().replace(/:/g, '');
  // Ambient loop: stops (a still, mid-strength halo) under Reduce Motion and Reduced effects. ONE shared pulse per speed drives every
  // halo on screen (a list of 30 haloed rows used to run 30 separate repeating animations while scrolling).
  const { ambient } = useMotion();
  const pulse = useSharedPulse(durationMs * 1.6, ambient);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: 0.7 + pulse.value * 0.3 }));
  const spread = Math.max(4, Math.round(size * reach));
  const box = size + spread * 2;
  const edge = size / box; // where the photo's edge falls on the gradient
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -spread, top: -spread, width: box, height: box }, animatedStyle]}>
      <Svg width={box} height={box}>
        <Defs>
          <RadialGradient id={gradientId} cx="50%" cy="50%" r="50%">
            {/* Empty behind the photo: the photos are see-through cut-outs, so a filled centre would tint the player's background. */}
            <Stop offset={0} stopColor={color} stopOpacity={0} />
            <Stop offset={Math.max(0, edge - 0.04)} stopColor={color} stopOpacity={0} />
            <Stop offset={Math.max(0, edge - 0.03)} stopColor={color} stopOpacity={opacity} />
            <Stop offset={edge + (1 - edge) * 0.45} stopColor={color} stopOpacity={opacity * 0.38} />
            <Stop offset={1} stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={box / 2} cy={box / 2} r={box / 2} fill={`url(#${gradientId})`} />
      </Svg>
    </Animated.View>
  );
}
const PrestigeGlow = React.memo(PrestigeGlowBase);

interface PlayerAvatarProps {
  playerId: string | null | undefined;
  size?: number;
  tier?: string | null;
  /** Initials (or a team code) shown in the ring when there is no photo to load. */
  fallbackLabel?: string | null;
  /** Feed the shared fallback chain (lib/avatarFallback): monogram initials, position colour, defense team logo. */
  name?: string | null;
  position?: string | null;
  team?: string | null;
  style?: StyleProp<ViewStyle>;
  /**
   * Decorative by default (hidden from VoiceOver / TalkBack): next to a name the avatar would only add an empty or duplicate stop.
   * Pass a label (the player's name) ONLY when the avatar is the sole content of a pressable that has no label of its own;
   * it is then exposed as an image with that label.
   */
  accessibilityLabel?: string;
  /** Exported share images: draw initials on the position colour, never a real photo or team mark. */
  monogramOnly?: boolean;
  /**
   * Fires once this avatar has "settled" — the headshot finished loading,
   * failed to load, or there was never an id to load in the first place.
   * `react-native-view-shot`'s own docs note that `captureRef` does NOT wait
   * for in-flight `Image` loads: a caller that needs a snapshot to include
   * remote photos must trigger the capture only after every avatar's load
   * has resolved. Screens that render this off-screen for a view-shot
   * capture (see TradeShareCard/RecapShareCard) use this to gate that
   * capture; normal in-app usage can ignore it.
   */
  onLoadSettle?: () => void;
}

/**
 * Sleeper's headshot CDN is public and keyed by player_id — no backend proxy
 * needed (matches modules/player_images.py's get_player_headshot_url on the
 * web app). Many players (rookies, IDP, deep bench) have no photo on file,
 * so a load failure quietly falls back to a blank avatar circle rather than
 * a broken-image icon.
 *
 * When `tier` is passed, the avatar gets a colored ring matching the same
 * prestige-tier ladder the web app's portrait frames use (see
 * modules/player_tier_identity.py's portrait_frame_classes).
 *
 * Headshots rarely change and this component re-renders across nearly every
 * list screen, so `expo-image`'s disk cache (persists across app restarts,
 * unlike RN's own `Image`) avoids re-fetching the same photo every time.
 */
export default function PlayerAvatar({ playerId, size: designSize = 40, tier, fallbackLabel, name, position, team, style, monogramOnly, onLoadSettle, accessibilityLabel }: PlayerAvatarProps) {
  // The shared photo scale (lib/playerAnatomy PLAYER_PHOTO_SCALE) is applied here, once, to every caller's design size.
  const size = photoPx(designSize);
  const { colors, isDark } = useThemeMode();
  const { reduced } = useMotion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Keyed by id so a recycled list row that now shows another player retries
  // its photo instead of inheriting the previous player's failure.
  const [failed, setFailed] = useState<{ id: string | null | undefined; keys: string[] }>({ id: playerId, keys: [] });
  const failedKeys = failed.id === playerId ? failed.keys : [];
  const source = pickAvatarSource({ playerId, name, label: fallbackLabel, position, team, monogramOnly }, failedKeys);
  const dimension = { width: size, height: size, borderRadius: size / 2 };
  // Colour with meaning: the ring is the player's POSITION colour (the "who"). Tier is a separate cue (gem pips / the ice ramp); it only
  // colours the ring for a player whose position is unknown.
  const ringPosition = position ?? (source.kind === 'monogram' ? source.position : null);
  const positionRing = ringPosition ? positionColor(ringPosition, isDark, '') : '';
  const ringColor = positionRing || (tier ? resolvePlayerTier(tier, isDark).color : colors.border);
  const ring = { borderWidth: tier || positionRing ? 2 : StyleSheet.hairlineWidth, borderColor: ringColor };
  // Same gate as the ring color: only a caller-supplied tier can glow,
  // never the plain untiered border.
  const glowColor = tier ? resolvePlayerTier(tier, isDark).color : ringColor;
  const glowIntensity = tier ? tierGlowIntensity(resolvePlayerTier(tier, isDark).tierId) : null;

  // Nothing will ever load for this avatar — settle immediately so a caller
  // waiting on onLoadSettle (e.g. a share-card capture gate) doesn't hang.
  useEffect(() => {
    if (source.kind !== 'headshot') {
      onLoadSettle?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.key]);

  const a11yProps = accessibilityLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
    : ({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const);

  if (source.kind === 'helmet') {
    return (
      <View style={[{ width: size, height: size }, style]} {...a11yProps}>
        {glowIntensity ? <PrestigeGlow size={size} color={glowColor} intensity={glowIntensity} /> : null}
        <View style={[styles.fallback, dimension, ring]}>
          <TeamHelmet team={source.team} size={Math.round(size * 0.68)} />
        </View>
      </View>
    );
  }

  if (source.kind === 'monogram') {
    const tint = source.position ? positionBadgeColors(source.position, isDark, colors.textPrimary, colors.textTertiary) : null;
    return (
      <View style={[{ width: size, height: size }, style]} {...a11yProps}>
        {glowIntensity ? <PrestigeGlow size={size} color={glowColor} intensity={glowIntensity} /> : null}
        <View style={[styles.fallback, dimension, ring, tint ? { backgroundColor: tint.fill } : null]}>
          {designSize >= 24 ? (
            <AppText style={[styles.fallbackText, { fontSize: Math.max(12, Math.round(size * 0.34)) }, tint ? { color: tint.text } : null]} numberOfLines={1} allowFontScaling={false}>
              {source.label}
            </AppText>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={[{ width: size, height: size }, style]} {...a11yProps}>
      {glowIntensity ? <PrestigeGlow size={size} color={glowColor} intensity={glowIntensity} /> : null}
      <Image
        source={{ uri: source.url }}
        style={[dimension, ring] as StyleProp<ImageStyle>}
        cachePolicy="disk"
        // Fades in once loaded so lists do not pop (180ms; a 120ms fade under Reduce Motion).
        transition={reduced ? REDUCED_FADE_MS : IMAGE_FADE_MS}
        // Checked ~45 real Sleeper headshots across positions/eras: every
        // source photo is landscape (roughly 300x200-350x254), so `cover`
        // against this square avatar box always crops left/right only — the
        // full photo height (and whatever headroom Sleeper framed above the
        // helmet) already shows with zero vertical slack to shift. `top`
        // is therefore a no-op on every image sampled today, same pixels as
        // the previous implicit `center` default; it's set explicitly (rather
        // than left to center) as a defensive default in case a future/rare
        // headshot ships portrait-oriented, where it would anchor the
        // face/helmet instead of letting a center crop clip it. `contentFit`
        // is made explicit too so this isn't relying on expo-image's default.
        contentFit="cover"
        contentPosition="top"
        onLoad={() => onLoadSettle?.()}
        onError={() => {
          setFailed({ id: playerId, keys: [...failedKeys, source.key] });
          onLoadSettle?.();
        }}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fallback: {
      backgroundColor: colors.surfaceSolid,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    fallbackText: {
      color: colors.textTertiary,
      fontWeight: '800',
    },
  });
}
