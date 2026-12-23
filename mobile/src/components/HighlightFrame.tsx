import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { highlightOverlayStyle, highlightWrapperStyle } from '../lib/highlightFrameStyle';
import { radii } from '../theme';

/**
 * App equivalent of web-next's HighlightTarget: marks the one row a deep link
 * (Waivers `playerId`) named with an accent outline. Renders children
 * untouched when `active` is false. The outline is an overlay inside the
 * row's own bounds (no border/padding), so toggling never shifts layout.
 * `onReveal` gets the frame's window-space
 * top so the owning list can scroll it into view.
 */
export default function HighlightFrame({
  active,
  onReveal,
  children,
}: {
  active: boolean;
  onReveal?: (windowY: number) => void;
  children: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const ref = useRef<View>(null);
  useEffect(() => {
    if (!active || !onReveal) return;
    const t = setTimeout(() => {
      ref.current?.measureInWindow((_x, y) => onReveal(y));
    }, 300);
    return () => clearTimeout(t);
  }, [active, onReveal]);
  const overlay = highlightOverlayStyle(active, colors.accent, radii.lg);
  return (
    <View ref={ref} collapsable={false} style={highlightWrapperStyle(active)}>
      {children}
      {overlay ? <View pointerEvents="none" style={overlay} /> : null}
    </View>
  );
}
