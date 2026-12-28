/**
 * The one rule for every pop-up that opens BY ITSELF (the two daily games, "Did this trade happen?"). Pure and
 * storage-agnostic so `node --test` covers it (components/AutoPopupSheet.tsx and lib/autoPopupStore.ts bind it to the app).
 *
 * Why it exists (build 69, "this popup won't go away"): the games opened over a brand-new account that had no league yet,
 * two or three of them were mounted at once (each one you closed uncovered the next), and closing was only remembered per
 * pick in storage that is wiped on sign-out. The rules now:
 *   1. Never for someone without a connected league, and never in their first session.
 *   2. At most ONE auto pop-up per app open (the slot below). The rest wait for the next open.
 *   3. Closing one is remembered for that calendar day, in memory and in storage, so an app resume or an account reload
 *      cannot bring it back.
 * A pop-up the person opens from its own card ignores all of this: the games stay reachable.
 */

/** The first session is launch 1. Auto pop-ups start from the second app open. */
export const MIN_LAUNCH_FOR_AUTO_POPUP = 2;

/** Local calendar day, "2026-12-28". The day a close is remembered for. */
export function localDayKey(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface AutoOpenInput {
  /** true: has a connected league. false: none. null: not known yet (treated as no). */
  hasLeague: boolean | null;
  /** This app open's number for this account (1 = first session). null: not known yet. */
  launchCount: number | null;
  /** The day this pop-up was last closed, or null. */
  dismissedDay: string | null;
  today: string;
}

/** May this pop-up open on its own right now? (The slot is checked separately, at claim time.) */
export function mayAutoOpen(input: AutoOpenInput): boolean {
  if (input.hasLeague !== true) return false;
  if (input.launchCount === null || input.launchCount < MIN_LAUNCH_FOR_AUTO_POPUP) return false;
  if (input.dismissedDay === input.today) return false;
  return true;
}

/** One slot per app open: the first pop-up to claim it owns it until the app is closed. */
export function createAutoPopupSlot() {
  let owner: string | null = null;
  return {
    /** true if `id` now owns (or already owned) the slot. */
    claim(id: string): boolean {
      if (owner === null) owner = id;
      return owner === id;
    },
    owner(): string | null {
      return owner;
    },
    reset(): void {
      owner = null;
    },
  };
}

export const autoPopupSlot = createAutoPopupSlot();

export interface DayStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const DISMISS_PREFIX = 'fgl:auto-popup-closed-day:';
const LAUNCH_KEY = 'fgl:launch-count';

/** "Closed today" memory: in memory first (survives a sign-out purge and a failed write), then the store. */
export function createDismissals(store: DayStore) {
  const memory = new Map<string, string>();
  return {
    async get(kind: string): Promise<string | null> {
      const inMemory = memory.get(kind);
      if (inMemory) return inMemory;
      try {
        const stored = await store.get(DISMISS_PREFIX + kind);
        if (stored) memory.set(kind, stored);
        return stored;
      } catch {
        return null;
      }
    },
    async set(kind: string, day: string): Promise<void> {
      memory.set(kind, day);
      try {
        await store.set(DISMISS_PREFIX + kind, day);
      } catch {
        /* the in-memory copy still holds for this app open */
      }
    },
    peek(kind: string): string | null {
      return memory.get(kind) ?? null;
    },
  };
}

/** Counts app opens. `bump` runs at most once per process; later calls return the same answer. */
export function createLaunchCounter(store: DayStore) {
  let pending: Promise<number | null> | null = null;
  return {
    bump(): Promise<number | null> {
      if (!pending) {
        pending = (async () => {
          try {
            const raw = await store.get(LAUNCH_KEY);
            const previous = Number.parseInt(raw ?? '0', 10);
            const next = (Number.isFinite(previous) && previous > 0 ? previous : 0) + 1;
            await store.set(LAUNCH_KEY, String(next));
            return next;
          } catch {
            return null;
          }
        })();
      }
      return pending;
    },
    /** Test and sign-out hook: forget the counted open so the next account is counted on its own. */
    reset(): void {
      pending = null;
    },
  };
}
