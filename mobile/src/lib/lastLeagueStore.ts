/**
 * The change signal behind "the last league opened" (lib/lastLeague.ts). The value itself stays in the per-user
 * storage, so it can never be one account's league under another's login; this only says "it changed, read it again".
 * Pure TS with no imports, so it is testable on its own.
 */
type Listener = () => void;

const listeners = new Set<Listener>();
let version = 0;

/** Tells every subscriber (the bottom bar, useLastLeague) to read the last league again. */
export function notifyLastLeagueChanged(): void {
  version += 1;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // One bad subscriber must not stop the others.
    }
  }
}

export function subscribeLastLeague(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes on every notification; the snapshot for useSyncExternalStore. */
export function lastLeagueVersion(): number {
  return version;
}
