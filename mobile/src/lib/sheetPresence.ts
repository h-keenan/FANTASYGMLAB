// The shared Sheet's presence (pure, so the node test runner can check every step).
//
// A closing Sheet has three stages: its card slides out ("leaving"), its Modal is hidden but still MOUNTED (`retained`: React Native
// can only report iOS's real `onDismiss` from a Modal that is still mounted), and finally nothing is rendered. Unmounting the Modal
// straight after the slide used to leave no signal at all, so the app waited on a fixed timer before it let anything navigate or
// present (lib/nativeDismissals.ts). Now the Modal's `onDismiss` ends the retention; a guard ends it too, so nothing can hang.

export interface SheetPresence {
  /** The card is on screen (open, or still sliding out). */
  mounted: boolean;
  /** The card is sliding out; the Modal is still visible. */
  leaving: boolean;
  /** The Modal is still rendered: visible, or hidden and waiting for the native dismissal. */
  retained: boolean;
}

export type SheetPresenceAction =
  | { type: 'open' }
  /** The slide-out starts. */
  | { type: 'leave' }
  /** The card is gone (slide finished, swiped away, or reduced motion). `signal`: a native `onDismiss` will report. */
  | { type: 'hide'; signal: boolean }
  /** The Modal reported the native dismissal, or the guard gave up waiting. */
  | { type: 'dismissed' };

export function sheetPresenceInitial(open: boolean): SheetPresence {
  return { mounted: open, leaving: false, retained: open };
}

export function sheetPresenceReduce(state: SheetPresence, action: SheetPresenceAction): SheetPresence {
  switch (action.type) {
    case 'open':
      return state.mounted && !state.leaving && state.retained ? state : { mounted: true, leaving: false, retained: true };
    case 'leave':
      return state.leaving ? state : { ...state, leaving: true };
    case 'hide':
      return { mounted: false, leaving: false, retained: action.signal && state.retained };
    case 'dismissed':
      // A Modal that was only hidden behind a newer pop-up also reports onDismiss: the sheet is still open then, keep it.
      return state.retained && !state.mounted ? { ...state, retained: false } : state;
    default:
      return state;
  }
}

/** Whether a Sheet renders anything at all (its Modal may be hidden but retained). */
export function sheetRenders(open: boolean, state: SheetPresence): boolean {
  return open || state.mounted || state.retained;
}

/** Whether its Modal is presented (visible) rather than only waiting to report its dismissal. */
export function sheetPresented(open: boolean, state: SheetPresence): boolean {
  return open || state.mounted;
}
