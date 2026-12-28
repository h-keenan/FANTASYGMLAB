import React, { useRef } from 'react';
import type { AccessibilityRole, StyleProp, View, ViewStyle } from 'react-native';

import PressableScale from '../PressableScale';
import { armZoom } from '../../lib/zoom';

/**
 * A tappable window on The Desk. It measures itself, arms the zoom with its rectangle, then opens its page: the page zooms out of
 * this very window (components/desk/ZoomPage.tsx) and Back zooms into it again. If the window cannot be measured the page simply
 * opens without the zoom.
 */
export default function ZoomWindow({
  onOpen,
  children,
  style,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = 'button',
  testID,
}: {
  onOpen: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  testID?: string;
}) {
  const ref = useRef<View>(null);
  const press = () => {
    const node = ref.current;
    if (!node) return onOpen();
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      onOpen();
    };
    node.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) armZoom({ x, y, w, h });
      go();
    });
    // A measure that never answers must not swallow the tap.
    setTimeout(go, 250);
  };
  return (
    <PressableScale ref={ref} onPress={press} style={style} accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} testID={testID}>
      {children}
    </PressableScale>
  );
}
