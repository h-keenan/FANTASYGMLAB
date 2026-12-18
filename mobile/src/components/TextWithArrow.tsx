import React from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import AppText from './AppText';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconNames';
import { useThemeMode } from '../context/ThemeModeContext';

/**
 * A text link/label with a trailing shared arrow icon (replaces typed "label →" / "label ↗"). The icon takes the text style's color
 * so the arrow always matches its label, and sits in a row beside the text (never nested in the Text) so it aligns at any font scale.
 * Web twin: the inline `<Icon name="arrow-right" size="sm" />` after the label.
 */
export default function TextWithArrow({
  children,
  style,
  icon = 'arrow-right',
  numberOfLines,
}: {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
  icon?: Extract<IconName, 'arrow-right' | 'arrow-left' | 'arrow-up-right'>;
  numberOfLines?: number;
}) {
  const { colors } = useThemeMode();
  const color = StyleSheet.flatten(style)?.color;
  const tint = typeof color === 'string' ? color : colors.textSecondary;
  return (
    <View style={styles.row}>
      <AppText style={[style, styles.text]} numberOfLines={numberOfLines}>
        {children}
      </AppText>
      <Icon name={icon} size="sm" color={tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  text: { flexShrink: 1 },
});
