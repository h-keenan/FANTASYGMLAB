// Navigate only once every pop-up is really gone (pure: the stack and the timers are passed in; the tests share it).
//
// A pop-up that leads to another page ("Open Full Profile", "View on Waivers") used to close ITSELF and navigate in the same
// tick. Closing one pop-up un-hides the one under it (lib/overlayStack.ts: a hidden pop-up stays mounted, so the team sheet
// the quick view was opened from becomes visible again), so iOS was asked to present that Modal again while it was still
// dismissing the quick view AND while the page underneath changed. iOS drops a present that overlaps a dismissal and keeps
// the invisible window, which swallows every touch: the app looks frozen. The sequence is therefore: dismiss every pop-up
// (the X's path, `closeAll`), wait until the stack is empty, let the native dismissal finish, then navigate.

import { overlayStack, type OverlayStack } from "./overlayStack.ts";

export interface AfterOverlaysTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** Native fade/slide of a closing Modal is ~300ms; this is the time given to it after the last pop-up unmounts. */
export const OVERLAY_SETTLE_MS = 380;
/** If the stack never empties (a pop-up that ignores its dismiss), navigate anyway after this long. */
export const OVERLAY_MAX_WAIT_MS = 2000;

/**
 * Close every pop-up, then run `task` once. Runs at once when no pop-up is open. Returns a cancel function (call it when the
 * caller unmounts). `task` never runs twice.
 */
export function runAfterOverlaysClosed(
  stack: Pick<OverlayStack, "size" | "closeAll" | "subscribe">,
  task: () => void,
  timers: AfterOverlaysTimers,
  options: { settleMs?: number; maxWaitMs?: number } = {},
): () => void {
  const settleMs = options.settleMs ?? OVERLAY_SETTLE_MS;
  const maxWaitMs = options.maxWaitMs ?? OVERLAY_MAX_WAIT_MS;
  if (stack.size() === 0) {
    task();
    return () => {};
  }
  let done = false;
  let settle: unknown = null;
  let unsubscribe: (() => void) | null = null;
  let guard: unknown = null;
  const finish = () => {
    if (done) return;
    done = true;
    unsubscribe?.();
    if (settle != null) timers.clearTimeout(settle);
    if (guard != null) timers.clearTimeout(guard);
    task();
  };
  unsubscribe = stack.subscribe(() => {
    if (done || stack.size() > 0 || settle != null) return;
    settle = timers.setTimeout(finish, settleMs);
  });
  guard = timers.setTimeout(finish, maxWaitMs);
  stack.closeAll();
  // closeAll can empty a stack that notifies synchronously; make sure the settle still starts.
  if (!done && stack.size() === 0 && settle == null) settle = timers.setTimeout(finish, settleMs);
  return () => {
    done = true;
    unsubscribe?.();
    if (settle != null) timers.clearTimeout(settle);
    if (guard != null) timers.clearTimeout(guard);
  };
}

/** The app's own use: the shared overlay stack and real timers. Every pop-up that navigates away goes through this. */
export function closeOverlaysThen(task: () => void): () => void {
  return runAfterOverlaysClosed(overlayStack, task, { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) });
}
