/**
 * The Desk's data: one small store that keeps the last good read of each part (glance, moves, live) in memory and on the device,
 * so the Desk opens from saved data and then refreshes. Storage and the three reads are passed in, so this runs under node --test.
 *
 * Rules: a 404 (an older server) means "this part does not exist": it is cleared and the screen hides it, never an error. Any
 * other failure keeps what was saved and marks the part as failed, so the screen can say when it last updated. Nothing here
 * invents a value.
 */
import { EMPTY_DESK_SNAPSHOT, type DeskGlance, type DeskLive, type DeskMoves, type DeskSnapshot } from './deskTypes.ts';

export const DESK_SNAPSHOT_KEY = 'fgl:desk-snapshot:v1';
/** A saved Desk older than this is not shown (lineups and scores go stale). */
export const DESK_SNAPSHOT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export type DeskPartName = 'glance' | 'moves' | 'live';

export interface DeskState {
  snapshot: DeskSnapshot;
  hydrated: boolean;
  /** The part has answered at least once this session (or was restored). */
  loaded: Record<DeskPartName, boolean>;
  /** The last try of this part failed (not a 404). */
  failed: Record<DeskPartName, boolean>;
  /** The server answered 404: an older server without this part. */
  missing: Record<DeskPartName, boolean>;
}

export interface DeskStoreDeps {
  fetchGlance: () => Promise<DeskGlance>;
  fetchMoves: () => Promise<DeskMoves>;
  fetchLive: () => Promise<DeskLive>;
  postDone: (moveId: string, done: boolean) => Promise<unknown>;
  storage: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };
  now?: () => number;
}

const none = (): Record<DeskPartName, boolean> => ({ glance: false, moves: false, live: false });

export function isMissingEndpoint(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return status === 404 || status === 405 || status === 501;
}

export function createDeskStore(deps: DeskStoreDeps) {
  const now = deps.now ?? Date.now;
  let state: DeskState = { snapshot: EMPTY_DESK_SNAPSHOT, hydrated: false, loaded: none(), failed: none(), missing: none() };
  const listeners = new Set<() => void>();
  const inflight: Partial<Record<DeskPartName, Promise<void>>> = {};
  let generation = 0;

  const set = (next: Partial<DeskState>) => {
    state = { ...state, ...next };
    for (const l of [...listeners]) l();
  };
  const persist = () => {
    void deps.storage.set(DESK_SNAPSHOT_KEY, JSON.stringify(state.snapshot)).catch(() => {});
  };

  async function hydrate(): Promise<void> {
    if (state.hydrated) return;
    const gen = generation;
    try {
      const raw = await deps.storage.get(DESK_SNAPSHOT_KEY);
      if (gen !== generation) return;
      const parsed = raw ? (JSON.parse(raw) as DeskSnapshot) : null;
      if (parsed && typeof parsed === 'object') {
        const fresh = (at: number | null) => typeof at === 'number' && now() - at <= DESK_SNAPSHOT_MAX_AGE_MS;
        // Anything fetched this session already is newer than the saved copy: keep it.
        const cur = state.snapshot;
        const snapshot: DeskSnapshot = {
          glance: cur.glance ?? (fresh(parsed.glanceAt) ? parsed.glance : null),
          glanceAt: cur.glance ? cur.glanceAt : fresh(parsed.glanceAt) ? parsed.glanceAt : null,
          moves: cur.moves ?? (fresh(parsed.movesAt) ? parsed.moves : null),
          movesAt: cur.moves ? cur.movesAt : fresh(parsed.movesAt) ? parsed.movesAt : null,
          live: cur.live ?? (fresh(parsed.liveAt) ? parsed.live : null),
          liveAt: cur.live ? cur.liveAt : fresh(parsed.liveAt) ? parsed.liveAt : null,
        };
        set({ snapshot, hydrated: true, loaded: { glance: state.loaded.glance || Boolean(snapshot.glance), moves: state.loaded.moves || Boolean(snapshot.moves), live: state.loaded.live || Boolean(snapshot.live) } });
        return;
      }
    } catch {
      /* unreadable save: start empty */
    }
    if (gen === generation) set({ hydrated: true });
  }

  function refreshPart(part: DeskPartName): Promise<void> {
    if (inflight[part]) return inflight[part] as Promise<void>;
    const gen = generation;
    const run = async () => {
      try {
        const data = await (part === 'glance' ? deps.fetchGlance() : part === 'moves' ? deps.fetchMoves() : deps.fetchLive());
        if (gen !== generation) return;
        const at = now();
        const snapshot: DeskSnapshot = { ...state.snapshot, [part]: data, [`${part}At`]: at } as DeskSnapshot;
        set({ snapshot, loaded: { ...state.loaded, [part]: true }, failed: { ...state.failed, [part]: false }, missing: { ...state.missing, [part]: false } });
        persist();
      } catch (err) {
        if (gen !== generation) return;
        if (isMissingEndpoint(err)) {
          const snapshot: DeskSnapshot = { ...state.snapshot, [part]: null, [`${part}At`]: null } as DeskSnapshot;
          set({ snapshot, loaded: { ...state.loaded, [part]: true }, failed: { ...state.failed, [part]: false }, missing: { ...state.missing, [part]: true } });
          persist();
        } else {
          set({ failed: { ...state.failed, [part]: true }, loaded: { ...state.loaded, [part]: state.loaded[part] || state.failed[part] } });
        }
      } finally {
        delete inflight[part];
      }
    };
    const p = run();
    inflight[part] = p;
    return p;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate,
    refresh(parts: DeskPartName[] = ['glance', 'moves', 'live']): Promise<void> {
      return Promise.all(parts.map(refreshPart)).then(() => undefined);
    },
    /** Check a move off (or back on) at once, tell the server, and put it back if the server says no. */
    async setMoveDone(moveId: string, done: boolean): Promise<boolean> {
      const before = state.snapshot.moves;
      if (!before?.moves) return false;
      const apply = (value: boolean): DeskMoves => {
        const moves = (before.moves ?? []).map((m) => (m.id === moveId ? { ...m, done: value } : m));
        const open = moves.filter((m) => !m.done).length;
        const state2 = open > 0 ? 'moves' : before.state === 'moves' ? 'all_done' : before.state;
        return { ...before, moves, open_count: open, done_count: moves.length - open, state: state2 };
      };
      set({ snapshot: { ...state.snapshot, moves: apply(done) } });
      try {
        const res = (await deps.postDone(moveId, done)) as { ok?: boolean } | undefined;
        if (res && res.ok === false) throw new Error('not saved');
        persist();
        return true;
      } catch {
        set({ snapshot: { ...state.snapshot, moves: before } });
        return false;
      }
    },
    /** Sign-out or account switch: forget everything in memory (the device copy goes with the account purge). */
    reset() {
      generation += 1;
      for (const k of Object.keys(inflight)) delete inflight[k as DeskPartName];
      state = { snapshot: EMPTY_DESK_SNAPSHOT, hydrated: false, loaded: none(), failed: none(), missing: none() };
      for (const l of [...listeners]) l();
    },
  };
}

export type DeskStore = ReturnType<typeof createDeskStore>;
