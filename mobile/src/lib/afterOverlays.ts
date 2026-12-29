// Navigate only once every pop-up is really gone (pure: the stack, the tracker and the timers are passed in; the tests share it).
//
// A pop-up that leads to another page ("Open Full Profile", "View on Waivers") used to close ITSELF and navigate in the same
// tick. Closing one pop-up un-hides the one under it (lib/overlayStack.ts: a hidden pop-up stays mounted, so the team sheet
// the quick view was opened from becomes visible again), so iOS was asked to present that Modal again while it was still
// dismissing the quick view AND while the page underneath changed. iOS drops a present that overlaps a dismissal and keeps
// the invisible window, which swallows every touch: the app looks frozen. The sequence is therefore: dismiss every pop-up
// (the X's path, `closeAll`), wait until the stack is empty AND every native dismissal has finished (lib/nativeDismissals.ts:
// the real `onDismiss` where React Native gives one, a timer where it cannot), then navigate.

import { overlayStack, type OverlayStack } from "./overlayStack.ts";
import { nativeDismissals, type NativeDismissals } from "./nativeDismissals.ts";

export interface AfterOverlaysTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** Time given for the unmount cleanups to register their dismissals after the stack empties. */
export const OVERLAY_REGISTER_MS = 50;
/** If the pop-ups never finish going away, navigate anyway after this long. */
export const OVERLAY_MAX_WAIT_MS = 3000;

export function runAfterOverlaysClosed(
  stack: Pick<OverlayStack, "size" | "closeAll" | "subscribe">,
  dismissals: Pick<NativeDismissals, "pending" | "subscribe">,
  task: () => void,
  timers: AfterOverlaysTimers,
  options: { registerMs?: number; maxWaitMs?: number } = {},
): () => void {
  const registerMs = options.registerMs ?? OVERLAY_REGISTER_MS;
  const maxWaitMs = options.maxWaitMs ?? OVERLAY_MAX_WAIT_MS;
  if (stack.size() === 0 && dismissals.pending() === 0) {
    task();
    return () => {};
  }
  let done = false;
  let register: unknown = null;
  let guard: unknown = null;
  const unsubs: (() => void)[] = [];
  const stop = () => {
    done = true;
    unsubs.forEach((u) => u());
    if (register != null) timers.clearTimeout(register);
    if (guard != null) timers.clearTimeout(guard);
  };
  const finish = () => {
    if (done) return;
    stop();
    task();
  };
  const check = () => {
    if (done || stack.size() > 0) return;
    // The stack is empty: give the unmounting pop-ups a moment to report their dismissals, then wait for all of them.
    if (register == null) {
      register = timers.setTimeout(() => {
        register = null;
        if (dismissals.pending() === 0 && stack.size() === 0) finish();
      }, registerMs);
      return;
    }
  };
  unsubs.push(stack.subscribe(check));
  unsubs.push(
    dismissals.subscribe(() => {
      if (!done && register == null && stack.size() === 0 && dismissals.pending() === 0) finish();
    }),
  );
  guard = timers.setTimeout(finish, maxWaitMs);
  stack.closeAll();
  check();
  return stop;
}

/** The app's own use: the shared overlay stack, the shared dismissal tracker and real timers. Every pop-up that navigates away goes through this. */
export function closeOverlaysThen(task: () => void): () => void {
  return runAfterOverlaysClosed(overlayStack, nativeDismissals, task, { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) });
}
