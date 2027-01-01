// The one screen-reader announcer (web only). A single polite region and a single assertive region are mounted once in the root
// layout (components/LiveAnnouncer.tsx); everything that needs to be SPOKEN calls `announce(message)` from an effect or an event
// handler, never from render. Rules it enforces:
//   - a message is spoken once: the same text at the same priority inside DEDUPE_MS is dropped (React strict mode runs effects
//     twice, and a toast re-rendering is not a new toast);
//   - empty text says nothing;
//   - it is a store outside React, so a component mounted already filled (a toast) can still be heard, because the region it
//     is spoken into was there first.
// Never call it per tick of a clock or for content that was already on screen when the page loaded.

export type AnnouncePriority = "polite" | "assertive";

export interface AnnouncerMessage {
  /** Increases on every accepted message, so the region can re-speak identical text later. */
  id: number;
  text: string;
}

/** The same text at the same priority inside this window is one announcement. */
export const DEDUPE_MS = 1200;

type Listener = (priority: AnnouncePriority, message: AnnouncerMessage) => void;

const listeners = new Set<Listener>();
const lastSpoken: Record<AnnouncePriority, { text: string; at: number }> = {
  polite: { text: "", at: 0 },
  assertive: { text: "", at: 0 },
};
let counter = 0;

export function announce(message: string, priority: AnnouncePriority = "polite"): void {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text) return;
  const now = Date.now();
  const last = lastSpoken[priority];
  if (last.text === text && now - last.at < DEDUPE_MS) return;
  lastSpoken[priority] = { text, at: now };
  counter += 1;
  const entry = { id: counter, text };
  for (const listener of listeners) listener(priority, entry);
}

export function subscribeAnnouncer(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper: forget the dedupe memory. */
export function resetAnnouncerForTests(): void {
  lastSpoken.polite = { text: "", at: 0 };
  lastSpoken.assertive = { text: "", at: 0 };
  counter = 0;
}
