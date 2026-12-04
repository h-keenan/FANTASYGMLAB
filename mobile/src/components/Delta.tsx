import React from 'react';
import { View, type StyleProp, type TextStyle } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { DELTA_ARROW, DELTA_WORD, deltaDirection, formatDeltaValue } from '../lib/colorMeaning';
import { FS } from '../theme';

/**
 * THE shared delta (colour with meaning): a green triangle-up or an amber triangle-down plus a signed number, so a change reads three
 * ways (arrow, sign, colour). Down is amber, never red; flat is a slate dash. Renders nothing when `value` is missing or not finite: a
 * delta is never fabricated. `pill` draws a tinted capsule. Web twin: components/ui/Delta.tsx.
 */
export default function Delta({
  value,
  decimals = 0,
  suffix = '',
  label,
  pill = false,
  epsilon = 0,
  hideFlat = false,
  size = FS.bodySm,
  style,
  testID = 'delta',
}: {
  value: number | null | undefined;
  decimals?: number;
  suffix?: string;
  label?: string;
  pill?: boolean;
  epsilon?: number;
  hideFlat?: boolean;
  size?: number;
  style?: StyleProp<TextStyle>;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const dir = deltaDirection(value, epsilon);
  if (dir === null || typeof value !== 'number') return null;
  if (dir === 'flat' && hideFlat) return null;
  const color = dir === 'up' ? colors.deltaUp : dir === 'down' ? colors.deltaDown : colors.deltaFlat;
  const text = dir === 'flat' ? `0${suffix}` : formatDeltaValue(value, decimals, suffix);
  const spoken = `${DELTA_WORD[dir]} ${dir === 'flat' ? '' : formatDeltaValue(Math.abs(value), decimals, suffix)}${label ? ` ${label}` : ''}`.trim();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={spoken}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }, pill ? { backgroundColor: `${color}26`, borderColor: `${color}61`, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 } : null]}
    >
      <AppText style={[{ color, fontSize: size * 0.7, fontWeight: '800' }, style]} accessibilityElementsHidden importantForAccessibility="no">
        {DELTA_ARROW[dir]}
      </AppText>
      <AppText style={[{ color, fontSize: size, fontWeight: '800' }, style]} accessibilityElementsHidden importantForAccessibility="no">
        {text}
      </AppText>
      {label ? (
        <AppText style={[{ color, fontSize: size, fontWeight: '600' }, style]} accessibilityElementsHidden importantForAccessibility="no">
          {label}
        </AppText>
      ) : null}
    </View>
  );
}
