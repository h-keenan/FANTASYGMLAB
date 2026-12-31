/**
 * A display choice (theme, density) that did not reach the server stays marked "not saved yet" on this device and is saved
 * later. Until then the server's older answer must never overwrite it. One flow for web and app (byte-identical twins):
 * the screen passes where the mark is kept and how a save is sent.
 */

/** What to show once the server has answered: a choice not saved yet beats the server's older value. */
export function choiceToShow<T extends string>(pending: T | null | undefined, server: T | null | undefined): T | null {
  return pending ?? server ?? null;
}

/** After a save of `saved` succeeded: the mark stays when a newer choice was made meanwhile, and goes when it was this one. */
export function pendingAfterSave<T extends string>(pending: T | null | undefined, saved: T): T | null {
  return pending && pending !== saved ? pending : null;
}

export interface ChoiceStore<T extends string> {
  /** The choice marked "not saved yet" for the signed-in account, or null. */
  readPending: () => Promise<T | null> | T | null;
  writePending: (value: T) => Promise<void> | void;
  clearPending: () => Promise<void> | void;
  /** Sends the choice to the account; rejects when it did not reach the server. */
  save: (value: T) => Promise<unknown>;
}

/** A new choice: marked "not saved yet", sent, and unmarked only when that same choice went through. True when saved. */
export async function saveChoice<T extends string>(store: ChoiceStore<T>, value: T): Promise<boolean> {
  // The mark is written first; a web store answers at once, so the save still leaves in the same tick.
  const marked = store.writePending(value);
  if (marked instanceof Promise) await marked;
  try {
    await store.save(value);
  } catch {
    return false;
  }
  if (pendingAfterSave(await store.readPending(), value) === null) await store.clearPending();
  return true;
}

/**
 * The server answered (null when the account never chose): the value to show, and a choice still not saved is sent again
 * now. The caller applies the returned value unless the person has already chosen again in this session.
 */
export async function reconcileChoice<T extends string>(store: ChoiceStore<T>, server: T | null | undefined): Promise<T | null> {
  const pending = (await store.readPending()) ?? null;
  const shown = choiceToShow(pending, server);
  // Not waited for: on a slow connection the choice must show now, and the next start sends it again if this fails.
  if (pending) void saveChoice(store, pending).catch(() => {});
  return shown;
}
