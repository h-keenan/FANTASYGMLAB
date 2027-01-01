import { useEffect, type RefObject } from 'react';
import { AccessibilityInfo, Platform, findNodeHandle } from 'react-native';

import { noteSurfaceOpened } from './announceGate';
import { createOpenerTracker } from './openerFocus';

/**
 * Screen-reader focus for pop-ups. On open the pop-up's title takes focus (so it is read first, not the page behind); on close
 * focus goes back to the control that opened it (iOS; TalkBack already returns on its own). The opener is the last control
 * PressableScale saw pressed just before the pop-up opened; a pop-up that opened by itself has none and focus is left alone.
 */
const openers = createOpenerTracker<unknown>();

/** PressableScale calls this on every press. */
export function noteOpener(node: unknown): void {
  if (node) openers.note(node);
}

const FOCUS_DELAY_MS = 350;

function focusNode(node: unknown): void {
  try {
    const tag = findNodeHandle(node as never);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  } catch {
    // A control that is gone has nothing to focus: leave focus where the system put it.
  }
}

/** Mount a pop-up's header with this: focus its title now, and give focus back to the opener when it unmounts. */
export function useSheetFocus(titleRef: RefObject<unknown>): void {
  useEffect(() => {
    noteSurfaceOpened();
    const opener = openers.recent();
    let alive = true;
    const timer = setTimeout(() => {
      AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => {
          if (alive && on) focusNode(titleRef.current);
        })
        .catch(() => {});
    }, FOCUS_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
      if (!opener || Platform.OS !== 'ios') return;
      setTimeout(() => {
        AccessibilityInfo.isScreenReaderEnabled()
          .then((on) => {
            if (on) focusNode(opener);
          })
          .catch(() => {});
      }, FOCUS_DELAY_MS);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
