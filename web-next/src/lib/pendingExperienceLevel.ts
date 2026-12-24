// Pure logic for the "answered before sign-in" experience level. No imports, so it is byte-identical in web-next
// and mobile (listed in IDENTICAL in scripts/check_lib_twins.mjs) and runs under plain node tests.
//
// A visitor can answer "Have you played before?" while signed out, when POST /v1/preferences cannot take it. The
// answer is kept locally as a pending value and flushed right after the first successful sign-in or sign-up. The
// pending value is cleared only once it is saved, or once the account turns out to have its own level already.

export const PENDING_EXPERIENCE_KEY = "fgl:pending-experience-level";

export type PendingExperienceLevel = "new_to_fantasy" | "beginner" | "advanced";

export function parsePendingExperienceLevel(value: unknown): PendingExperienceLevel | null {
  return value === "new_to_fantasy" || value === "beginner" || value === "advanced" ? value : null;
}

export type FlushOutcome =
  | { status: "none" }
  | { status: "kept_server" }
  | { status: "saved"; level: PendingExperienceLevel }
  | { status: "failed" };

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
    await deps.save(pending);
  } catch {
    return { status: "failed" };
  }
  await Promise.resolve(deps.clear()).catch(() => undefined);
  return { status: "saved", level: pending };
}
