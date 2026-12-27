import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';

/**
 * Rows on the page itself: a hairline above and below, rows separated by the rows' own dividers. No card, fill or border box
 * (the "Apple dark" look). Web twin: the `.plain-list` class in app/globals.css.
 */
export default function PlainList({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => StyleSheet.create({ list: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border } }), [colors]);
  return (
    <View style={[styles.list, style]} testID={testID}>
      {children}
    </View>
  );
}
