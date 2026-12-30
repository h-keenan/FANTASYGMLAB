import React, { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { positionColor } from '../theme';

/**
 * The avatar slot for a college prospect: his school's logo in a ring tinted by his position. We store no player photo
 * for prospects, so it is never a face; with no logo (or one that fails to load) it is a neutral shield, never a wrong
 * picture. Web twin: web-next/src/components/ProspectAvatar.tsx.
 */
export default function ProspectAvatar({ logo, position, size = 44 }: { logo?: string | null; position: string; size?: number }) {
  const { isDark, colors } = useThemeMode();
  const [failed, setFailed] = useState(false);
  const ring = positionColor(position, isDark, colors.border);
  const showLogo = Boolean(logo) && !failed;
  return (
    <View
      testID="prospect-avatar"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: ring, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.glass }}
    >
      {showLogo ? (
        <Image source={{ uri: logo as string }} style={{ width: size * 0.7, height: size * 0.7 }} contentFit="contain" cachePolicy="memory-disk" transition={0} recyclingKey={logo as string} onError={() => setFailed(true)} />
      ) : (
        <Svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24">
          <Path d="M12 2.5l8 3v6.2c0 4.7-3.2 8.6-8 9.8-4.8-1.2-8-5.1-8-9.8V5.5l8-3z" fill={ring} opacity={0.85} />
        </Svg>
      )}
    </View>
  );
}
