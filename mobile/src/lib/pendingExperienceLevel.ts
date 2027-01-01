// Pure logic for the "answered before sign-in" experience level. No imports, so it is byte-identical in web-next
// and mobile (listed in IDENTICAL in scripts/check_lib_twins.mjs) and runs under plain node tests.
//
// A visitor can answer "Have you played before?" while signed out, when POST /v1/preferences cannot take it. The
// answer is kept locally as a pending value and flushed right after the first successful sign-in or sign-up. The
// pending value is cleared only once it is saved, or once the account turns out to have its own level already.

export const PENDING_EXPERIENCE_KEY = "fgl:pending-experience-level";

/** The answer a SIGNED-IN account gave in setup that could not be saved. Unlike the signed-out pending value above, it belongs to
 * that one account: it is stored under that user's scope (`u:<id>:<this key>`, kept across sign-out), so another account on the
 * same device never reads it. Cleared by the next successful save of a level. */
export const UNSAVED_EXPERIENCE_KEY = "fgl:unsaved-experience-level";

export type PendingExperienceLevel = "new_to_fantasy" | "beginner" | "advanced";

export function parsePendingExperienceLevel(value: unknown): PendingExperienceLevel | null {
  return value === "new_to_fantasy" || value === "beginner" || value === "advanced" ? value : null;
}

export type FlushOutcome =
  | { status: "none" }
  | { status: "kept_server" }
  | { status: "saved"; level: PendingExperienceLevel }
  | { status: "failed" };

/** A route that answers "ok: false" in the body did not save it, whatever the HTTP status was. */
export function wasSaved(result: unknown): boolean {
  return !(result && typeof result === "object" && (result as { ok?: unknown }).ok === false);
}

export interface SetupSaveDeps {
  save: (level: PendingExperienceLevel) => Promise<unknown>;
  /** Stores the answer for THIS account (never a shared slot) so the next start or sign-in saves it. */
  keep: (level: PendingExperienceLevel) => void | Promise<void>;
  /** Drops a kept answer: a later choice that did save replaces it. */
  forget: () => void | Promise<void>;
}

/** First-time setup: saves the chosen level. A failed save (rejected, or answered ok:false) keeps the answer for the account instead
 * of losing it; a save that worked clears anything kept. Never throws. */
export async function saveSetupExperienceLevel(level: PendingExperienceLevel, deps: SetupSaveDeps): Promise<"saved" | "kept"> {
  let saved = false;
  try {
    saved = wasSaved(await deps.save(level));
  } catch {
    saved = false;
  }
  if (saved) await Promise.resolve(deps.forget()).catch(() => undefined);
  else await Promise.resolve(deps.keep(level)).catch(() => undefined);
  return saved ? "saved" : "kept";
}

export interface FlushPendingDeps {
  /** The level the account already has on the server (null when never answered). */
  serverLevel: unknown;
  read: () => unknown | Promise<unknown>;
  clear: () => void | Promise<void>;
  save: (level: PendingExperienceLevel) => Promise<unknown>;
}

/** Pushes a pending answer to the account. Never overwrites a level the server already has, clears the pending value
 * only after a successful save (or when the server level wins), and keeps it for the next sign-in when the save fails. */
export async function flushPendingExperienceLevel(deps: FlushPendingDeps): Promise<FlushOutcome> {
  let pending: PendingExperienceLevel | null;
  try {
    pending = parsePendingExperienceLevel(await deps.read());
  } catch {
    return { status: "none" };
  }
  if (!pending) return { status: "none" };
  if (parsePendingExperienceLevel(deps.serverLevel)) {
    await Promise.resolve(deps.clear()).catch(() => undefined);
    return { status: "kept_server" };
  }
  try {
    if (!wasSaved(await deps.save(pending))) return { status: "failed" };
  } catch {
    return { status: "failed" };
  }
  await Promise.resolve(deps.clear()).catch(() => undefined);
  return { status: "saved", level: pending };
}
