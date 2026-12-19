/**
 * Last-known Home data (saved leagues + /v1/me) for stale-while-revalidate: Home paints, and auto-routes into the
 * league's Today view, from this device's copy while the live reads are in flight, instead of holding a skeleton
 * for two cold round trips. Per-user (userStorage); purged on sign-out with the rest of the account keys.
 * Web twin: lib/todaySnapshot.ts (Today's own last-known view).
 */
export const HOME_SNAPSHOT_KEY = 'fgl:home-snapshot';
/** A copy older than this is not painted (a stale league list is worse than a skeleton). */
export const HOME_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface HomeSnapshot<League, Me> {
  leagues: League[];
  me: Me | null;
  savedAt: number;
}

export function serializeHomeSnapshot<League, Me>(leagues: League[], me: Me | null, now: number = Date.now()): string {
  const snapshot: HomeSnapshot<League, Me> = { leagues, me, savedAt: now };
  return JSON.stringify(snapshot);
}

export function parseHomeSnapshot<League, Me>(raw: string | null, now: number = Date.now()): HomeSnapshot<League, Me> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.leagues) || typeof parsed.savedAt !== 'number') return null;
    if (now - parsed.savedAt > HOME_SNAPSHOT_MAX_AGE_MS || parsed.savedAt > now + 60_000) return null;
    return { leagues: parsed.leagues, me: parsed.me ?? null, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}
