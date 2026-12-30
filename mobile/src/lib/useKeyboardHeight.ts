import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * The height of the on-screen keyboard while it is up, on both platforms, for anything that must lift itself above it (the shared
 * KeyboardAvoid, the GM orb menu and the league switcher, which sit at the bottom of their own Modal and have a search field).
 *
 * iOS never resizes a window for the keyboard, so it reports on the will-show/will-hide events. Android used to resize the window
 * (adjustResize) and needed nothing; with edge-to-edge on (always, since Expo SDK 54) the window is no longer resized, so the
 * keyboard covers the bottom of the screen and React Native reports it instead: ReactRootView sends keyboardDidShow with
 * `height` = IME inset minus the system bars (so the navigation bar is not counted twice), keyboardDidHide when it goes.
 */
export function useKeyboardHeight(enabled = true): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setHeight(0);
      return;
    }
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return height;
}

/** The keyboard height on Android only (0 on iOS): for a ScrollView whose iOS side is already handled by automaticallyAdjustKeyboardInsets. */
export function useAndroidKeyboardHeight(): number {
  const height = useKeyboardHeight(Platform.OS === 'android');
  return Platform.OS === 'android' ? height : 0;
}
