import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useThemeMode } from '../../context/ThemeModeContext';
import { FRIEND_GLYPHS, type FriendGlyphName } from '../../lib/friendGlyphs';

/** One beginner-league line glyph (lib/friendGlyphs.ts), drawn like the web twin (web-next/src/components/friends/FriendGlyph.tsx). Decorative. */
export function FriendGlyph({ name, size = 24, color }: { name: FriendGlyphName; size?: number; color?: string }) {
  const { colors } = useThemeMode();
  const stroke = color ?? colors.textSecondary;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {FRIEND_GLYPHS[name].map((d, i) => (
        <Path key={i} d={d} />
      ))}
    </Svg>
  );
}

/** A glyph in a round well, as drawn on the beginner screens (48 for choices). */
export function GlyphWell({ name, size = 48, tone }: { name: FriendGlyphName; size?: number; tone?: 'accent' }) {
  const { colors } = useThemeMode();
  return (
    <View style={[styles.well, { width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.1)' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <FriendGlyph name={name} size={Math.round(size * 0.5)} color={tone === 'accent' ? colors.accent : colors.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  well: { alignItems: 'center', justifyContent: 'center' },
});
