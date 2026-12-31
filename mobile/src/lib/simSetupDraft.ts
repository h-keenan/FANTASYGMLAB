/**
 * Keeps a half-filled Fantasy Sim setup while the person goes off to connect a league and comes back (app and web, byte-identical
 * twin). Held in memory only (no storage): it lives as long as the app or tab session and is taken exactly once, so a draft left
 * behind never decorates a later new game. A draft older than `SIM_SETUP_DRAFT_MAX_AGE_MS` is dropped.
 */
import { registerAccountCacheReset } from "./accountCaches.ts";

export const SIM_SETUP_DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

let held: { state: unknown; at: number } | null = null;

export function saveSimSetupDraft(state: unknown, now: number = Date.now()): void {
  held = { state, at: now };
}

/** The saved draft, once: reading it clears it. Null when none was saved or it is too old. */
export function takeSimSetupDraft<T>(now: number = Date.now()): T | null {
  const draft = held;
  held = null;
  if (!draft || now - draft.at > SIM_SETUP_DRAFT_MAX_AGE_MS) return null;
  return draft.state as T;
}

// A half-filled setup belongs to the account that typed it.
registerAccountCacheReset(() => {
  held = null;
});
