/**
 * Last-known Today, kept on this device so the next open paints real content at hydration instead of a skeleton while the
 * server answers (stale-while-revalidate across page loads; lib/requestCache.ts does the same across tab switches in memory).
 *
 * Isolation (docs/audits/2026-11-account-isolation.md): the entry lives under the signed-in user's scope
 * (`u:<userId>:fgl:today-snapshot:v1:<league>:<lens>`, lib/accountScope.ts userScopedKey), so another account on the same
 * browser reads a different key, and sign-out / a user change purges every `u:` key (userStorage purgeAccountStorage).
 * Every reader passes the user id and every entry carries it again; a mismatch reads as nothing.
 *
 * Honesty: the page marks a snapshot as "updating" until the real answer lands, and never writes one while privacy mode
 * is on (the stored body would carry masked labels). Entries older than SNAPSHOT_MAX_AGE_MS are ignored, bodies over
 * SNAPSHOT_MAX_BYTES are not written, and a handful of leagues are kept (least recently written first out).
 */
import type { DashboardResponse, LeagueTeamRankingsResponse, MatchupResponse, MyTeamNeedsResponse } from "./api";
import { registerAccountCacheReset } from "./accountCaches";
import { userScopedKey } from "./accountScope";
import { isPrivacyMode } from "./privacy";

export const SNAPSHOT_KEY_BASE = "fgl:today-snapshot:v1:";
/** Older than this reads as nothing: a week-old matchup would be misleading even with the "updating" marker. */
export const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** Per entry; a bigger payload is not stored (localStorage is small and synchronous). */
export const SNAPSHOT_MAX_BYTES = 450_000;
/** Entries kept per user (different leagues / lenses). */
export const SNAPSHOT_MAX_ENTRIES = 4;

export interface TodaySnapshot {
  v: 1;
  uid: string;
  leagueId: string;
  lens: string;
  at: number;
  dashboard: DashboardResponse;
  matchup?: MatchupResponse;
  needs?: MyTeamNeedsResponse;
  rankings?: LeagueTeamRankingsResponse;
}

export type TodaySnapshotPart = Partial<Pick<TodaySnapshot, "dashboard" | "matchup" | "needs" | "rankings">>;

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function keyFor(userId: string | null | undefined, leagueId: string, lens: string): string | null {
  return userScopedKey(userId, `${SNAPSHOT_KEY_BASE}${leagueId}:${lens}`);
}

export function readTodaySnapshot(
  userId: string | null | undefined,
  leagueId: string,
  lens: string,
  now: number = Date.now(),
  maxAgeMs: number = SNAPSHOT_MAX_AGE_MS,
): TodaySnapshot | null {
  const key = keyFor(userId, leagueId, lens);
  if (!key) return null;
  try {
    const parsed = JSON.parse(store()?.getItem(key) ?? "null") as Partial<TodaySnapshot> | null;
    if (!parsed || parsed.v !== 1 || parsed.uid !== userId || parsed.leagueId !== leagueId || parsed.lens !== lens) return null;
    if (typeof parsed.at !== "number" || now - parsed.at > maxAgeMs || parsed.at > now + 60_000) return null;
    if (!parsed.dashboard || typeof parsed.dashboard !== "object" || !Array.isArray(parsed.dashboard.items)) return null;
    return parsed as TodaySnapshot;
  } catch {
    return null;
  }
}

/** Sibling reads that landed before their dashboard body did (the dashboard is the slowest read); merged when it is written. */
const pendingParts = new Map<string, TodaySnapshotPart>();

/** Drops any parts waiting for a dashboard (account switch, tests). */
export function resetTodaySnapshotPending(): void {
  pendingParts.clear();
}
registerAccountCacheReset(resetTodaySnapshotPending);

/** Merges `part` into the entry for this user + league + lens (creating it once a dashboard body exists). Never throws. */
export function writeTodaySnapshot(
  userId: string | null | undefined,
  leagueId: string,
  lens: string,
  part: TodaySnapshotPart,
  now: number = Date.now(),
): void {
  const key = keyFor(userId, leagueId, lens);
  const s = store();
  if (!key || !s || !userId || isPrivacyMode()) return;
  try {
    const prev = readTodaySnapshot(userId, leagueId, lens, now);
    const dashboard = part.dashboard ?? prev?.dashboard;
    if (!dashboard) {
      // The other reads are only meaningful beside a dashboard body: hold them until it lands.
      pendingParts.set(key, { ...pendingParts.get(key), ...part });
      return;
    }
    const waiting = pendingParts.get(key);
    pendingParts.delete(key);
    if (waiting) part = { ...waiting, ...part };
    const next: TodaySnapshot = {
      v: 1,
      uid: userId,
      leagueId,
      lens,
      at: now,
      dashboard,
      matchup: part.matchup ?? prev?.matchup,
      needs: part.needs ?? prev?.needs,
      rankings: part.rankings ?? prev?.rankings,
    };
    const json = JSON.stringify(next);
    if (json.length > SNAPSHOT_MAX_BYTES) {
      s.removeItem(key);
      return;
    }
    s.setItem(key, json);
    pruneTodaySnapshots(userId, key);
  } catch {
    /* quota or storage unavailable: the page simply has no snapshot next time */
  }
}

/** Keeps the newest SNAPSHOT_MAX_ENTRIES entries of this user (always `keep`). */
function pruneTodaySnapshots(userId: string, keep: string): void {
  const s = store();
  const stem = userScopedKey(userId, SNAPSHOT_KEY_BASE);
  if (!s || !stem) return;
  const entries: { key: string; at: number }[] = [];
  for (let i = 0; i < s.length; i += 1) {
    const k = s.key(i);
    if (!k || !k.startsWith(stem)) continue;
    let at = 0;
    try {
      const parsed = JSON.parse(s.getItem(k) ?? "null") as { at?: number } | null;
      if (typeof parsed?.at === "number") at = parsed.at;
    } catch {
      /* unreadable entries sort oldest and go first */
    }
    entries.push({ key: k, at });
  }
  if (entries.length <= SNAPSHOT_MAX_ENTRIES) return;
  entries.sort((x, y) => y.at - x.at);
  for (const entry of entries.slice(SNAPSHOT_MAX_ENTRIES)) {
    if (entry.key !== keep) s.removeItem(entry.key);
  }
}

export function clearTodaySnapshot(userId: string | null | undefined, leagueId: string, lens: string): void {
  const key = keyFor(userId, leagueId, lens);
  if (!key) return;
  try {
    store()?.removeItem(key);
  } catch {
    /* ignore */
  }
}
