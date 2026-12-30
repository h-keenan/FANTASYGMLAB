import type { LeaguesGlanceResponse } from './leaguesGlance.ts';

/**
 * Stale-while-revalidate cache for "All leagues at a glance" (My Leagues).
 *
 * The server builds every league's card before it answers, which can take a
 * long time, and the section used to forget its cards whenever the screen
 * unmounted, so every visit began from skeletons. This keeps the last good
 * response in memory plus device storage, keyed by user id with a timestamp:
 * the section paints it at once and a background refresh replaces it.
 *
 * Storage-agnostic and RN-free so `node --test` can exercise it.
 */

export const GLANCE_CACHE_KEY = 'fgl:leagues-glance';
/** A saved glance older than this is discarded rather than shown (waiver adds go stale). */
export const GLANCE_CACHE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** Most skeleton cards drawn while nothing is cached; more would be a wall of grey. */
export const GLANCE_SKELETON_CAP = 6;

export interface GlanceCacheEntry {
  userId: string;
  savedAt: number;
  data: LeaguesGlanceResponse;
}

export interface GlanceStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** One skeleton per saved league, at least one, never more than the cap. */
export function glanceSkeletonCount(savedLeagueCount: number): number {
  if (!Number.isFinite(savedLeagueCount) || savedLeagueCount < 1) return 1;
  return Math.min(Math.floor(savedLeagueCount), GLANCE_SKELETON_CAP);
}

/** Only a real Premium result with cards is worth keeping; upsells, empties and errors never replace a good copy. */
export function isCacheableGlance(data: LeaguesGlanceResponse | null | undefined): data is LeaguesGlanceResponse {
  return !!data && data.is_premium === true && Array.isArray(data.leagues) && data.leagues.length > 0;
}

/**
 * What to show after a refresh answered. An answer where every league failed to load is a failed refresh: the last good
 * cards stay and `failed` says so. Any other answer replaces them, so an archived or removed league never lingers.
 */
export function glanceAfterRefresh(
  current: LeaguesGlanceResponse | null,
  result: LeaguesGlanceResponse,
): { data: LeaguesGlanceResponse; failed: boolean } {
  const failedCount = (result.failed_leagues ?? []).length;
  const failed = failedCount > 0 && !isCacheableGlance(result);
  return { data: failed && current ? current : result, failed };
}

export function createGlanceCache(deps: {
  store: GlanceStore;
  fetchGlance: () => Promise<LeaguesGlanceResponse>;
  getUserId: () => string | null;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  let memory: GlanceCacheEntry | null = null;
  let inflight: { userId: string; promise: Promise<LeaguesGlanceResponse> } | null = null;

  const valid = (entry: GlanceCacheEntry | null, userId: string): entry is GlanceCacheEntry =>
    !!entry && entry.userId === userId && now() - entry.savedAt <= GLANCE_CACHE_MAX_AGE_MS && isCacheableGlance(entry.data);

  return {
    /** Synchronous memory read for the current user, or null. */
    peek(): GlanceCacheEntry | null {
      const userId = deps.getUserId();
      return userId && valid(memory, userId) ? memory : null;
    },

    /** Memory first, then device storage. Never throws. */
    async restore(): Promise<GlanceCacheEntry | null> {
      const userId = deps.getUserId();
      if (!userId) return null;
      if (valid(memory, userId)) return memory;
      try {
        const raw = await deps.store.get(GLANCE_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as GlanceCacheEntry;
        if (!valid(parsed, userId)) return null;
        // A refresh that finished while storage was being read is newer; keep it.
        const current = memory as GlanceCacheEntry | null;
        if (!current || current.userId !== userId || current.savedAt < parsed.savedAt) memory = parsed;
        return memory;
      } catch {
        return null;
      }
    },

    /** Fetches, persists a good result, and joins an in-flight fetch for the same user. Rejects on failure so callers keep what they show. */
    refresh(): Promise<LeaguesGlanceResponse> {
      const userId = deps.getUserId();
      if (inflight && inflight.userId === userId) return inflight.promise;
      const promise = deps
        .fetchGlance()
        .then(async (data) => {
          if (userId && isCacheableGlance(data) && deps.getUserId() === userId) {
            const entry: GlanceCacheEntry = { userId, savedAt: now(), data };
            memory = entry;
            try {
              await deps.store.set(GLANCE_CACHE_KEY, JSON.stringify(entry));
            } catch {
              /* memory copy still serves this session */
            }
          }
          return data;
        })
        .finally(() => {
          if (inflight && inflight.promise === promise) inflight = null;
        });
      inflight = { userId: userId ?? '', promise };
      return promise;
    },

    /** Account switch / sign-out: forget the memory copy (device storage is purged with the account scope). */
    reset(): void {
      memory = null;
      inflight = null;
    },
  };
}
