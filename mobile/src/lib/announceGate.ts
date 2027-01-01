/**
 * The once-only rule behind every screen-reader announcement for a result or an error (lib/useAnnounce.ts binds it to the app).
 * Pure so `node --test` covers it.
 *
 *  - Text that was there when its page or pop-up opened is old content: not spoken. Most errors are only rendered once there is one,
 *    so a text that APPEARS on a page already open is news and is spoken (`appearedLater`).
 *  - A new non-empty text is spoken once; the same text again is not (a re-render, a refresh that returns the same answer).
 *  - An empty text resets the gate, so the same error after a fresh attempt is spoken again.
 *  - Callers hand it a RESULT or an ERROR, never a field value or a clock: a message that changes every keystroke or tick would
 *    talk over the person. `minGapMs` is the backstop: a second different message inside the gap is dropped.
 */
export type AnnounceGate = {
  /** Feed the text currently shown; returns what to speak now, or null. */
  next: (text: string | null | undefined, nowMs?: number) => string | null;
};

export function createAnnounceGate({ minGapMs = 0 }: { minGapMs?: number } = {}): AnnounceGate {
  let primed = false;
  let last = '';
  let spokeAt = Number.NEGATIVE_INFINITY;
  return {
    next(text, nowMs = Date.now()) {
      const value = (text ?? '').trim();
      if (!primed) {
        primed = true;
        last = value;
        return null;
      }
      if (value === last) return null;
      if (!value) {
        last = '';
        return null;
      }
      if (nowMs - spokeAt < minGapMs) return null;
      last = value;
      spokeAt = nowMs;
      return value;
    },
  };
}

/** How long before a text appears its page or pop-up may have opened for the text to count as part of it. */
export const SURFACE_SETTLE_MS = 1000;
/** A page reports that it opened just after its texts mount, and VoiceOver moves to the title then, so a new text waits this long. */
export const APPEAR_DELAY_MS = 500;

/** True when a text mounted on a page or pop-up that was already open: neither opened within the settle time before it, nor since. */
export function appearedLater(mountedAtMs: number, surfaceOpenedAtMs: number): boolean {
  return mountedAtMs - surfaceOpenedAtMs > SURFACE_SETTLE_MS;
}

let surfaceOpenedAt = Date.now();
/** A page came into view or a pop-up opened (RootNavigator, lib/sheetFocus.ts). */
export function noteSurfaceOpened(nowMs: number = Date.now()): void {
  surfaceOpenedAt = nowMs;
}
export function lastSurfaceOpenedAt(): number {
  return surfaceOpenedAt;
}

/** Android speaks a live region on its own; iOS has no live regions and needs the explicit call. Never both. */
export function announcesExplicitly(os: string): boolean {
  return os === 'ios';
}
