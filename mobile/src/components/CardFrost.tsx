import React, { createContext, useContext } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';
import { useReduceTransparency } from '../lib/useReduceTransparency';

const InsideFrost = createContext(false);

/** True inside another card. */
export const useInsideCard = () => useContext(InsideFrost);

/** Wrap a frosted card's children: a card inside it then skips its own blur (one blur per spot on screen). */
export function FrostScope({ children }: { children: React.ReactNode }) {
  return <InsideFrost.Provider value>{children}</InsideFrost.Provider>;
}

/**
 * The blur behind a module (coridian_, 2026-12-28: the modules were "a little bit too clear"). Put it first inside a card that has
 * its own translucent fill; it softens the page picture behind the card so lines and lights do not run through the words. iOS only:
 * Android blur is slow and uneven, so there the card keeps its fill. Nothing under Reduce Transparency or the solid look.
 */
export default function CardFrost({ radius }: { radius: number }) {
  const { isDark } = useThemeMode();
  const reduce = useReduceTransparency();
  const nested = useContext(InsideFrost);
  if (nested || reduce || LOOK.surface !== 'frosted' || Platform.OS !== 'ios') return null;
  return <BlurView pointerEvents="none" intensity={32} tint={isDark ? 'dark' : 'light'} style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} />;
}
