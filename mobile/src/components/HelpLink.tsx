import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import PressableScale from './PressableScale';

import AppText from './AppText';
import { useOpenExternal } from './useOpenExternal';
import { useThemeMode } from '../context/ThemeModeContext';
import { LINK_HIT_SLOP, FS } from '../theme';
import { HELP_LINK_LABEL, supportMailto, type SupportContext } from '../lib/support';

/**
 * The one help / feedback entry (mailto, prefilled with where the user was).
 * Mirrors web-next/src/components/HelpLink.tsx.
 */
export default function HelpLink({
  context,
  label = HELP_LINK_LABEL,
  style,
}: {
  context?: SupportContext;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeMode();
  const openExternal = useOpenExternal();
  return (
    <PressableScale
      accessibilityRole="link"
      accessibilityLabel={label}
      hitSlop={LINK_HIT_SLOP}
      onPress={() => openExternal(supportMailto(context, 'app'))}
      style={[styles.hit, style]}
    >
      <AppText style={[styles.text, { color: colors.textTertiary }]}>{label}</AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  hit: { alignSelf: 'center', paddingVertical: 6 },
  text: { fontSize: FS.label, textDecorationLine: 'underline' },
});
