import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

import { APPEAR_DELAY_MS, announcesExplicitly, appearedLater, createAnnounceGate, lastSurfaceOpenedAt } from './announceGate';

/**
 * Say a RESULT or an ERROR out loud, once. iOS has no live regions, so it gets `announceForAccessibility`; Android already speaks
 * a live region, so it gets the props this returns and no call (never both). Spread the result on the text that shows the message.
 * A text that was there when its page or pop-up opened is not spoken; one that appears on an open page is. Never use it for a value that changes as the person
 * types or a clock ticks: pass the outcome ("Could not sign in. Try again."), not the field or the timer (lib/announceGate.ts).
 */
export function useAnnounce(text: string | null | undefined, options: { minGapMs?: number } = {}): { accessibilityLiveRegion?: 'polite' } {
  const gate = useRef(createAnnounceGate({ minGapMs: options.minGapMs })).current;
  const mounted = useRef(false);
  useEffect(() => {
    const firstText = mounted.current ? '' : (text ?? '').trim();
    mounted.current = true;
    const say = gate.next(text);
    if (!announcesExplicitly(Platform.OS)) return;
    if (say) AccessibilityInfo.announceForAccessibility(say);
    if (!firstText) return;
    const mountedAt = Date.now();
    const timer = setTimeout(() => {
      if (appearedLater(mountedAt, lastSurfaceOpenedAt())) AccessibilityInfo.announceForAccessibility(firstText);
    }, APPEAR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [gate, text]);
  return Platform.OS === 'android' ? { accessibilityLiveRegion: 'polite' } : {};
}

/** For a message shown by something else: speaks `text` when it changes, renders nothing (Android: no region, so it is silent there; pair with a live text). */
export function Announce({ text }: { text: string | null | undefined }): null {
  useAnnounce(text);
  return null;
}
