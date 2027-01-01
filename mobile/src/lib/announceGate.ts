/**
 * The once-only rule behind every screen-reader announcement for a result or an error (lib/useAnnounce.ts binds it to the app).
 * Pure so `node --test` covers it.
 *
 *  - The text already on screen when the component first renders is old content: never spoken.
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

/** Android speaks a live region on its own; iOS has no live regions and needs the explicit call. Never both. */
export function announcesExplicitly(os: string): boolean {
  return os === 'ios';
}
