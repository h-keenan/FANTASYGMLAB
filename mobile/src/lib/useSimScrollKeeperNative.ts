import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

import { overlayStack } from './overlayStack';
import { SIM_SCROLL_SETTLE_MS, simRememberScroll, simScrollToRestore, type SimScrollMemory } from './simScroll';

/**
 * Native counterpart of web-next's lib/useSimScrollKeeper.ts. The Fantasy Sim screen remembers its own ScrollView offset (per page key) and
 * puts the player back where they were when the last pop-up of ANY kind closes (player card, team, pick, claim, menus: all
 * register with the overlay stack). A page change (new `scrollKey`) is a deliberate reset to the top and is never undone.
 * Spread `scrollProps` on the ScrollView (scrollEventThrottle is part of it).
 */
export function useSimScrollKeeper(scrollRef: RefObject<ScrollView | null>, scrollKey: string) {
  const keyRef = useRef(scrollKey);
  const offset = useRef(0);
  const memory = useRef<SimScrollMemory | null>(null);
  const settlingUntil = useRef(0);
  const overlayOpen = useSyncExternalStore(overlayStack.subscribe, () => overlayStack.size() > 0, () => false);
  const wasOpen = useRef(false);

  const remember = useCallback(() => {
    memory.current = simRememberScroll(memory.current, { y: offset.current, key: keyRef.current, overlayOpen: overlayStack.size() > 0, settling: Date.now() < settlingUntil.current });
  }, []);

  // A new page: the screen has just scrolled itself to the top; start a fresh memory.
  useEffect(() => {
    keyRef.current = scrollKey;
    offset.current = 0;
    remember();
  }, [scrollKey, remember]);

  useEffect(() => {
    if (overlayOpen) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    settlingUntil.current = Date.now() + SIM_SCROLL_SETTLE_MS;
    const restore = () => {
      const target = simScrollToRestore(memory.current, { y: offset.current, key: keyRef.current });
      if (target !== null) scrollRef.current?.scrollTo({ y: target, animated: false });
    };
    const timers = [0, 60, 200, 500, 1000].map((ms) => setTimeout(restore, ms));
    const end = setTimeout(() => {
      settlingUntil.current = 0;
    }, SIM_SCROLL_SETTLE_MS);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(end);
    };
  }, [overlayOpen, scrollRef]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
      // A scroll the page did not ask for while settling (the offset fell back to the top) is put back at once.
      if (Date.now() < settlingUntil.current) {
        const target = simScrollToRestore(memory.current, { y: offset.current, key: keyRef.current });
        if (target !== null) {
          scrollRef.current?.scrollTo({ y: target, animated: false });
          return;
        }
      }
      remember();
    },
    [remember, scrollRef],
  );
  // The player took over: stop guarding.
  const onScrollBeginDrag = useCallback(() => {
    settlingUntil.current = 0;
  }, []);

  return { onScroll, onScrollBeginDrag, scrollEventThrottle: 32 } as const;
}
