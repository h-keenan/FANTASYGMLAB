// The per-league Team Situation cache behind GmStanceContext, as pure code (no React) so the node tests can run it.
// Consumers read ONE league's snapshot through useSyncExternalStore: an entry only changes identity when that league's
// stance changes, so a change re-renders the screens reading that league and nobody else.
//
// Rules this store keeps:
//  - a read that failed is NOT cached as "nothing declared": the league stays unloaded and is marked failed, and the
//    next load() after RETRY_AFTER_MS reads again (no timer, no loop: a retry only happens when something asks);
//  - one request in flight per league, shared by every caller;
//  - a failed save puts the previous value back (unless a newer pick was made) and tells every save-failure listener.

export type StanceValue = string;

export interface StanceEntry<S extends string = StanceValue, T extends string = string> {
  /** The raw declared stance, '' when nothing has been declared. */
  stance: S | '';
  strategy: T;
  isSet: boolean;
}

export interface StanceStoreDeps<S extends string, T extends string> {
  /** Reads the league's declared stance. */
  read: (leagueId: string) => Promise<{ stance?: S | '' | null; strategy?: T | null }>;
  /** Saves it. */
  write: (leagueId: string, stance: S) => Promise<unknown>;
  /** Client mirror of the stance -> strategy table (also the fallback when the server omits strategy). */
  strategyFor: (stance: S | '') => T;
  now?: () => number;
}

/** A failed read is not retried sooner than this, so a screen full of consumers mounting together shares one try. */
export const RETRY_AFTER_MS = 5_000;

export interface StanceStore<S extends string, T extends string> {
  subscribe: (listener: () => void) => () => void;
  getEntry: (leagueId: string) => StanceEntry<S, T> | undefined;
  /** True when the last read for this league failed and nothing is cached. */
  hasLoadFailed: (leagueId: string) => boolean;
  load: (leagueId: string, options?: { force?: boolean }) => Promise<StanceEntry<S, T> | undefined>;
  /** Re-reads every league whose last read failed (app foregrounded, network back). */
  retryFailed: () => void;
  set: (leagueId: string, stance: S) => void;
  /** Called once per failed save with the league id. Returns the unsubscribe. */
  onSaveFailed: (listener: (leagueId: string) => void) => () => void;
}

export function createStanceStore<S extends string, T extends string>(deps: StanceStoreDeps<S, T>): StanceStore<S, T> {
  const now = deps.now ?? Date.now;
  const entries = new Map<string, StanceEntry<S, T>>();
  const failedAt = new Map<string, number>();
  const inFlight = new Map<string, Promise<StanceEntry<S, T> | undefined>>();
  /** Bumped by every local pick; a read that started before the pick must not overwrite it. */
  const picks = new Map<string, number>();
  const listeners = new Set<() => void>();
  const failListeners = new Set<(leagueId: string) => void>();

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  function load(leagueId: string, options?: { force?: boolean }): Promise<StanceEntry<S, T> | undefined> {
    const cached = entries.get(leagueId);
    if (cached && !options?.force) return Promise.resolve(cached);
    const pending = inFlight.get(leagueId);
    if (pending) return pending;
    const lastFailure = failedAt.get(leagueId);
    if (lastFailure !== undefined && !options?.force && now() - lastFailure < RETRY_AFTER_MS) return Promise.resolve(undefined);

    const pickAtStart = picks.get(leagueId) ?? 0;
    const request = deps
      .read(leagueId)
      .then((result) => {
        failedAt.delete(leagueId);
        // A pick made while this read was out is newer than what the server told us.
        if ((picks.get(leagueId) ?? 0) !== pickAtStart && entries.has(leagueId)) return entries.get(leagueId);
        const stance = (result.stance || '') as S | '';
        const entry: StanceEntry<S, T> = { stance, strategy: result.strategy ?? deps.strategyFor(stance), isSet: Boolean(stance) };
        entries.set(leagueId, entry);
        emit();
        return entry;
      })
      .catch(() => {
        if (!entries.has(leagueId)) {
          failedAt.set(leagueId, now());
          emit();
        }
        return entries.get(leagueId);
      })
      .finally(() => {
        inFlight.delete(leagueId);
      });
    inFlight.set(leagueId, request);
    return request;
  }

  function set(leagueId: string, stance: S) {
    const previous = entries.get(leagueId);
    const token = (picks.get(leagueId) ?? 0) + 1;
    picks.set(leagueId, token);
    entries.set(leagueId, { stance, strategy: deps.strategyFor(stance), isSet: true });
    failedAt.delete(leagueId);
    emit();
    void deps.write(leagueId, stance).catch(() => {
      // Only undo our own pick; a newer one stays.
      if (picks.get(leagueId) === token) {
        if (previous) entries.set(leagueId, previous);
        else {
          // Nothing was known before this pick (it was made before the first read landed): the stance is unknown again, so mark it failed and let the retry offer show.
          entries.delete(leagueId);
          failedAt.set(leagueId, now());
        }
        emit();
      }
      for (const listener of [...failListeners]) listener(leagueId);
    });
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getEntry: (leagueId) => entries.get(leagueId),
    hasLoadFailed: (leagueId) => failedAt.has(leagueId) && !entries.has(leagueId),
    load,
    retryFailed() {
      for (const leagueId of [...failedAt.keys()]) void load(leagueId);
    },
    set,
    onSaveFailed(listener) {
      failListeners.add(listener);
      return () => {
        failListeners.delete(listener);
      };
    },
  };
}
