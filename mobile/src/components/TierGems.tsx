import React from 'react';
import { View } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { resolvePlayerTier, tierGemCount } from '../lib/playerTier';

/** Gem pips: the non-colour cue of the tier ramp (filled = the tier's level out of 4). Decorative; the tier name is always printed beside it. */
export default function TierGems({ tier, size = 6 }: { tier: string | null | undefined; size?: number }) {
  const { isDark } = useThemeMode();
  const identity = resolvePlayerTier(tier, isDark);
  const filled = tierGemCount(identity.tierId);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" testID="tier-gems" style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: 1, transform: [{ rotate: '45deg' }], backgroundColor: i < filled ? identity.color : 'transparent', borderWidth: 1, borderColor: identity.color, opacity: i < filled ? 1 : 0.4 }} />
      ))}
    </View>
  );
}
