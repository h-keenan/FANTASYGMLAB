import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * The height of the on-screen keyboard while it is up, for a pop-up that sits at the bottom of its own Modal (the GM orb menu,
 * the league switcher) and has a search field. iOS does not resize a Modal for the keyboard, so those pop-ups lift themselves by
 * this much and keep their results visible. Android resizes the window itself (the shared Sheet relies on the same), so it is 0 there.
 */
export function useKeyboardHeight(enabled = true): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !enabled) {
      setHeight(0);
      return;
    }
    const show = Keyboard.addListener('keyboardWillShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardWillHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return height;
}
