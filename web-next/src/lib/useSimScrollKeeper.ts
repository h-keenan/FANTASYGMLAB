"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { overlayStack } from "@/lib/overlayStack";
import { isScrollLocked, subscribeScrollLock } from "@/lib/scrollLock";
import { SIM_SCROLL_SETTLE_MS, simRememberScroll, simScrollToRestore, type SimScrollMemory } from "@/lib/simScroll";

/**
 * The Fantasy Sim page remembers its own scroll offset (per page key) and puts the player back where they were when the last
 * pop-up of ANY kind closes (player card, team, pick, claim, trade picker, menus: they all register with the overlay stack).
 * The overlay runtime already pins and restores the body; this is the page-owned guarantee that does not depend on how the
 * pop-up closed or what the browser does while it was pinned (a history traversal, a layout pass, a late scroll restore).
 * A page change (new `scrollKey`) is a deliberate reset to the top and is never undone. See lib/simScroll.ts.
 */
const anyOverlay = () => overlayStack.size() > 0 || isScrollLocked();
function subscribeBoth(listener: () => void): () => void {
  const a = overlayStack.subscribe(listener);
  const b = subscribeScrollLock(listener);
  return () => {
    a();
    b();
  };
}

export function useSimScrollKeeper(scrollKey: string): void {
  const keyRef = useRef(scrollKey);
  const memory = useRef<SimScrollMemory | null>(null);
  const settlingUntil = useRef(0);
  // Open = anything pinning the page: a registered pop-up, or a modal that only takes the scroll lock.
  const overlayOpen = useSyncExternalStore(subscribeBoth, anyOverlay, () => false);
  const wasOpen = useRef(false);

  const remember = () => {
    memory.current = simRememberScroll(memory.current, { y: window.scrollY, key: keyRef.current, overlayOpen: anyOverlay(), settling: Date.now() < settlingUntil.current });
  };

  // A new page: the screen has just scrolled itself to the top (SimGameContent's layout effect runs first); start a fresh memory.
  useEffect(() => {
    keyRef.current = scrollKey;
    remember();
  }, [scrollKey]);

  useEffect(() => {
    const onScroll = () => remember();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (overlayOpen) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    settlingUntil.current = Date.now() + SIM_SCROLL_SETTLE_MS;
    const restore = () => {
      const target = simScrollToRestore(memory.current, { y: window.scrollY, key: keyRef.current });
      if (target !== null) window.scrollTo({ top: target, left: 0, behavior: "instant" as ScrollBehavior });
    };
    const timers = [0, 60, 200, 500, 1000].map((ms) => window.setTimeout(restore, ms));
    const frame = window.requestAnimationFrame?.(restore);
    // A scroll the page did not ask for (a late history restore) is put back the moment it happens, until the player takes over.
    const guard = () => {
      if (Date.now() < settlingUntil.current) restore();
    };
    const stop = () => {
      settlingUntil.current = 0;
      cleanup();
    };
    const cleanup = () => {
      timers.forEach((t) => window.clearTimeout(t));
      if (frame !== undefined) window.cancelAnimationFrame?.(frame);
      window.clearTimeout(end);
      window.removeEventListener("scroll", guard);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("keydown", stop);
    };
    const end = window.setTimeout(cleanup, SIM_SCROLL_SETTLE_MS);
    window.addEventListener("scroll", guard, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("keydown", stop);
    return cleanup;
  }, [overlayOpen]);
}
