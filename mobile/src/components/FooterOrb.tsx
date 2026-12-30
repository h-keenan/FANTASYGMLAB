import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import BrandMark from './BrandMark';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { BAR_METRICS } from '../lib/bottomBarMetrics';
import { PILL_ORB_LABEL } from '../lib/bottomNav';
import { radii, type ThemeColors } from '../theme';

/**
 * The round button that leads the bottom bar on a page with its own tabs (twin of web's PillOrb): tap it for the main sections (Today,
 * Team, Trades, League, More), tap again to go back to the page's tabs. The small mark on its rim says what a tap does.
 */
export default function FooterOrb({ open, onPress }: { open: boolean; onPress: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      style={styles.orb}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={PILL_ORB_LABEL}
      accessibilityHint={open ? "Shows this page's tabs" : 'Shows the main sections'}
      accessibilityState={{ expanded: open }}
      testID="footer-orb"
    >
      <BrandMark width={24} height={16} />
      <View style={styles.cue}>
        <Icon name={open ? 'close' : 'chevron-up'} size="sm" color={colors.onAccent} />
      </View>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  const size = BAR_METRICS.buttonMinHeight;
  return StyleSheet.create({
    orb: { width: size, height: size, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.glassInset },
    cue: { position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  });
}
