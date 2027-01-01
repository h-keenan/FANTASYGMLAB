import React from 'react';
import { StyleSheet, Text, type TextProps } from 'react-native';

import { MAX_FONT_SCALE, typography } from '../theme';

export type AppTextVariant = keyof typeof typography;

interface AppTextProps extends TextProps {
  /** Shared typography role (theme.ts `typography`); explicit style still wins. */
  variant?: AppTextVariant;
  /** Lets a screen-reader focus call reach the text (pop-up titles). */
  ref?: React.Ref<Text>;
}

/**
 * Drop-in replacement for RN's `Text` that renders in Inter — the brand
 * sheet (theme.ts's own header comment) specifies Inter SemiBold/Medium/
 * Regular, but almost every screen hand-rolls its own fontSize/fontWeight
 * inline rather than reading the shared `typography` tokens, so there was
 * no single place to flip to change the rendered typeface. The classic
 * "patch Text.render once" trick doesn't work on this RN version (Text is
 * built with the new Flow `component(...)` syntax, not `forwardRef`, so
 * there's no `.render` static to intercept), and React 19 no longer applies
 * function-component `defaultProps` — so every screen's `<Text>` import was
 * swapped for this one instead.
 *
 * Weight-aware rather than a single flat family: a style's own `fontWeight`
 * (the existing 700/600/500/400 hierarchy every screen already sets) maps
 * to the matching Inter static weight file, so headings/labels/body text
 * keep reading at different visual weights instead of flattening to one
 * face. An explicit `fontFamily` in the caller's own style always wins
 * (e.g. GmOrb's monospace debug text).
 */
const WEIGHT_TO_INTER_FAMILY: Record<string, string> = {
  normal: 'Inter_400Regular',
  '100': 'Inter_400Regular',
  '200': 'Inter_400Regular',
  '300': 'Inter_400Regular',
  '400': 'Inter_400Regular',
  '500': 'Inter_500Medium',
  '600': 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  '700': 'Inter_700Bold',
  '800': 'Inter_800ExtraBold',
  '900': 'Inter_800ExtraBold',
};

function interFamilyFor(style: TextProps['style']): string {
  const flat = (StyleSheet.flatten(style) ?? {}) as { fontWeight?: string | number; fontFamily?: string };
  if (flat.fontFamily) return flat.fontFamily;
  const weight = String(flat.fontWeight ?? '400');
  return WEIGHT_TO_INTER_FAMILY[weight] ?? 'Inter_400Regular';
}

/**
 * React Native's default `flexShrink` is 0 (the web's is 1), so a long label, email or name in a row next to another
 * element runs past the row's edge and is cut off by the screen instead of wrapping. Every AppText therefore shrinks to
 * the room it has (wraps, or ellipsizes where the caller set `numberOfLines`); a style that must hold its width sets
 * `flexShrink: 0` and, being later in the array, wins.
 */
const BASE_TEXT_STYLE = { flexShrink: 1 } as const;

export default function AppText({ style, variant, ...rest }: AppTextProps) {
  const merged = variant ? [typography[variant], style] : style;
  return <Text maxFontSizeMultiplier={MAX_FONT_SCALE} {...rest} style={[BASE_TEXT_STYLE, { fontFamily: interFamilyFor(merged) }, merged]} />;
}
