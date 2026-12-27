import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** True when the device asks for less transparency (iOS Reduce Transparency). Frosted surfaces fall back to solid. Android reports false and is solid already. */
export function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((value) => {
        if (active) setReduced(Boolean(value));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (value) => setReduced(Boolean(value)));
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}
