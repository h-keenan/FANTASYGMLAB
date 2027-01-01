/**
 * Where a pop-up was opened from, so VoiceOver focus can go back there on close (components/SheetChrome.tsx binds it to the
 * app). Pure so `node --test` covers it. A press records its control; a pop-up that opens soon after takes that control as its
 * opener. A pop-up that opens by itself (an auto pop-up, no press just before) has no opener and focus is left alone.
 */
export const OPENER_WINDOW_MS = 5000;

export type OpenerTracker<T> = {
  note: (target: T, nowMs?: number) => void;
  /** The control pressed within the window, or null. */
  recent: (nowMs?: number) => T | null;
  clear: () => void;
};

export function createOpenerTracker<T>(windowMs: number = OPENER_WINDOW_MS): OpenerTracker<T> {
  let target: T | null = null;
  let at = Number.NEGATIVE_INFINITY;
  return {
    note(next, nowMs = Date.now()) {
      target = next;
      at = nowMs;
    },
    recent(nowMs = Date.now()) {
      return target !== null && nowMs - at <= windowMs ? target : null;
    },
    clear() {
      target = null;
    },
  };
}
