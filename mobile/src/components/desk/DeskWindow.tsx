import React, { type ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import { View } from 'react-native';

import { FrostedSurface } from './DeskSurface';

/**
 * The Desk's one panel surface (twin of web's components/desk/DeskWindow.tsx), shared by every home panel so a look change is
 * made once. lib/look.ts `deskWindow` picks frosted or solid inside DeskSurface (the one file the look guard lets blur).
 */
export default function DeskWindow({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  return (
    <View testID={testID} style={style}>
      <FrostedSurface>{children}</FrostedSurface>
    </View>
  );
}
