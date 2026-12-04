/**
 * Read-request coalescing for lib/api.ts's authorizedRequest.
 *
 * Two independent behaviors, both only for plain GETs that carry no caller
 * AbortSignal (a shared request must not be cancellable by one of its
 * consumers):
 *
 * 1. In-flight dedupe: while a GET for a given user + path is on the wire,
 *    every other caller for the same key awaits that one request instead of
 *    sending a duplicate. Always on. Before this, each page load sent
 *    `GET /v1/preferences` twice (ExperienceLevelContext and
 *    DisplayPreferencesContext both read it on mount).
 * 2. A very short result cache (REFERENCE_TTL_MS) for a small allowlist of
 *    league reference reads that several pages request back to back
 *    (rankings, draft picks, rosters, IDP values: Players and Trade
 *    Analyzer both pull all four). Any non-GET request clears it, so a
 *    change the user just made is never hidden behind a cached read.
 *
 * Every consumer gets its own copy of the body, so one page mutating its
 * response (sorting in place, say) can never leak into another's.
 */

import { registerAccountCacheReset } from "./accountCaches";

/** How long an allowlisted reference read is reused. Mobile's React Query
 * layer uses 30 s of staleness; the web stays well under that. */
export const REFERENCE_TTL_MS = 10_000;

/** League reference reads worth reusing across pages: pure functions of the
 * league + query string, identical for every page that asks. */
const CACHEABLE_PATH = new RegExp(
  "^/v1/leagues/[^/?]+/(rankings|draft-picks|rosters|idp/values)(\\?|$)" +
    // Fantasy Sim Home + lineup: opening a game starts them early (SimGameContent.openGame) and the tabs reuse the answer.
    // A game only changes through a write (any non-GET clears this cache), so a few seconds of reuse is exact.
    "|^/v1/sim/games/[0-9a-f-]{36}/(home|lineup)$" +
    // Trade Hub: the page starts these two beside the hub request (they used to wait for the hub to render first, a serial
    // 2nd round trip behind the slowest request on the page); the sections mounted later reuse the answer.
    "|^/v1/leagues/[^/?]+/trade-ideas/multi(\\?|$)|^/v1/players/value-signals$",
);

/**
 * Stale-while-revalidate for the four league tab reads (Today, My Team, Matchup, Waivers). Moving between tabs and
 * coming back to one used to wait on a full server round trip each time; now a recent answer is served at once and a
 * background request refreshes it for the next visit. Bounds: younger than TAB_FRESH_MS is served as is; up to
 * TAB_STALE_MS old is served and revalidated; older refetches normally. A payload the server marks `live` (games in
 * progress) is never served stale beyond the short reference window, and a caller that must see the newest answer
 * (live-score polling, manual refresh) passes `fresh`. Any write clears the store, as for the reference reads, and so
 * does an account switch (registerAccountCacheReset); keys already carry the access token and privacy view.
 */
export const TAB_FRESH_MS = 15_000;
export const TAB_STALE_MS = 3 * 60_000;
const TAB_PATH = /^\/v1\/leagues\/[^/?]+\/(dashboard|my-team|matchup|waivers)(\?|$)/;

/** The progressive first Dashboard call (`defer_trade_ideas=true`) is the page's own fresh-first-paint request and always
 * goes to the server; the full Dashboard read that follows it is the one held here. */
export function isTabPath(path: string): boolean {
  return TAB_PATH.test(path) && !path.includes("defer_trade_ideas=true");
}

const tabStore = new Map<string, { at: number; value: unknown }>();

function isLive(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { live?: unknown }).live === true;
}

/** True when a usable (fresh or stale-but-servable) copy of this tab read is already in memory. */
export function hasTabSnapshot(key: string, now: () => number = Date.now): boolean {
  const hit = tabStore.get(key);
  return Boolean(hit && !isLive(hit.value) && now() - hit.at < TAB_STALE_MS);
}

/** True only while the stored copy is young enough to need no revalidation. */
export function tabSnapshotFresh(key: string, now: () => number = Date.now): boolean {
  const hit = tabStore.get(key);
  return Boolean(hit && !isLive(hit.value) && now() - hit.at < TAB_FRESH_MS);
}

const inflight = new Map<string, Promise<unknown>>();
const recent = new Map<string, { at: number; value: unknown }>();
/** Bumped by clearRequestCache so a read that was already in flight when a
 * write landed is not stored as if it were fresh. */
let generation = 0;

/** A 200 body that says why it is not the data (`reason` set): never reused from the short result cache. */
function isGateAnswer(value: unknown): boolean {
  const reason = typeof value === "object" && value !== null ? (value as { reason?: unknown }).reason : undefined;
  return typeof reason === "string" && reason !== "";
}

export function cloneBody<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

export function isCacheablePath(path: string): boolean {
  return CACHEABLE_PATH.test(path);
}

/** Drops every cached/in-flight record. Called on any mutation and in tests. */
export function clearRequestCache(): void {
  generation += 1;
  inflight.clear();
  recent.clear();
  tabStore.clear();
}

registerAccountCacheReset(clearRequestCache);

/**
 * Runs `load` for `key`, sharing one request between concurrent callers and
 * (for `reusable` keys) reusing a successful result for REFERENCE_TTL_MS.
 */
export function coalesceRead<T>(
  key: string,
  reusable: boolean,
  load: () => Promise<T>,
  now: () => number = Date.now,
  swr: { enabled: boolean; fresh?: boolean } = { enabled: false },
): Promise<T> {
  if (swr.enabled && !swr.fresh) {
    const snap = tabStore.get(key);
    const age = snap ? now() - snap.at : Infinity;
    if (snap && !isLive(snap.value) && age < TAB_STALE_MS) {
      if (age >= TAB_FRESH_MS && !inflight.has(key)) {
        // Revalidate in the background; a failure keeps the older copy (it simply ages out).
        void coalesceRead<T>(key, reusable, load, now, { enabled: true, fresh: true }).catch(() => undefined);
      }
      return Promise.resolve(cloneBody(snap.value as T));
    }
  }
  if (reusable) {
    const hit = recent.get(key);
    if (hit) {
      if (now() - hit.at < REFERENCE_TTL_MS) return Promise.resolve(cloneBody(hit.value as T));
      recent.delete(key);
    }
  }
  const pending = inflight.get(key);
  if (pending) return (pending as Promise<T>).then(cloneBody);

  const startedIn = generation;
  const request = load().then(
    (value) => {
      if (inflight.get(key) === request) inflight.delete(key);
      // A gate answer (`reason`: wrong_phase, premium_required...) describes the game at that instant, not the data. Reusing it
      // is how a lineup read that raced the Start season write painted "Could not load your lineup" on the Team tab.
      if (reusable && startedIn === generation && !isGateAnswer(value)) recent.set(key, { at: now(), value });
      if (swr.enabled && startedIn === generation) tabStore.set(key, { at: now(), value: cloneBody(value) });
      return value;
    },
    (error: unknown) => {
      if (inflight.get(key) === request) inflight.delete(key);
      throw error;
    },
  );
  inflight.set(key, request);
  // The first caller keeps the original object; followers and later hits get copies.
  return reusable || swr.enabled ? request.then(cloneBody) : request;
}
