// Which native Modals are still animating away (pure: timers are injected; the tests share it).
//
// What React Native 0.81 does (read from Libraries/Modal/Modal.js and RCTModalHostViewComponentView.mm):
// - iOS runs the dismissal through UIKit and emits `onDismiss` from the dismiss completion block. The JS Modal keeps itself
//   rendered after `visible={false}` until that event arrives, then calls the `onDismiss` prop. So toggling `visible` gives a
//   REAL signal, and the Modal must stay mounted until it comes.
// - A Modal that is UNMOUNTED is removed from its superview, which makes native dismiss it, but its JS instance is gone, so
//   nothing reports back. Most owners here unmount their pop-up on close, so for them there is no signal: a timer stands in.
// - Android has no `onDismiss`: timer only.
// A pop-up must not be presented while another is still dismissing (UIKit drops the present and leaves a dead window), in either
// order: a covered sheet coming back while the top one leaves, or a new sheet opening while the old one leaves.

export interface DismissTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** Native fade/slide of a closing Modal is about 300ms: the stand-in when no signal can arrive. */
export const DISMISS_FALLBACK_MS = 380;
/** A real signal that never comes (a stuck Modal) is given up on after this long. */
export const DISMISS_MAX_MS = 1500;

export interface NativeDismissals {
  /** A Modal started dismissing. `signal`: true when its onDismiss will report (visible toggled), false when it was unmounted (timer only). */
  begin(id: string, signal: boolean): void;
  /** Its native dismissal finished (onDismiss). */
  done(id: string): void;
  pending(): number;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function createNativeDismissals(timers: DismissTimers): NativeDismissals {
  const open = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => {
    version += 1;
    listeners.forEach((l) => l());
  };
  const done = (id: string) => {
    if (!open.has(id)) return;
    timers.clearTimeout(open.get(id));
    open.delete(id);
    emit();
  };
  return {
    begin(id, signal) {
      if (open.has(id)) timers.clearTimeout(open.get(id));
      open.set(id, timers.setTimeout(() => done(id), signal ? DISMISS_MAX_MS : DISMISS_FALLBACK_MS));
      emit();
    },
    done,
    pending: () => open.size,
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    version: () => version,
  };
}

/** The app's one tracker. */
export const nativeDismissals: NativeDismissals = createNativeDismissals({ setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) });
