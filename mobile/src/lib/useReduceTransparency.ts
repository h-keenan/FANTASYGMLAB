import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** True while the phone's Reduce Transparency setting is on (iOS); the frosted surfaces then use their solid fill. */
export function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((v) => {
        if (alive) setReduce(Boolean(v));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', (v: boolean) => setReduce(Boolean(v)));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}
