/**
 * "I asked to join this league": remembered on this device so the person who made an account for an invite comes back to the league
 * and is joined once, without opening the link again. Stored only when they press "Create free account and join" or "I already have an
 * account" on the invite page, so a signed-in person who merely opens a link is never joined. It holds the league code and a time, nothing
 * else, and expires after an hour (the same window as the page to return to after sign-in, lib/protectedRouteReturn.ts). Web only: the
 * app keeps the same intent in memory (mobile/src/lib/pendingJoin.ts), because signing in there never reloads the app.
 */
const JOIN_INTENT_KEY = "fd_sim_join_intent";
export const JOIN_INTENT_TTL_MS = 60 * 60 * 1000;

type Reader = Pick<Storage, "getItem">;
type Writer = Pick<Storage, "setItem">;
type Remover = Pick<Storage, "removeItem">;

export function storeJoinIntent(storage: Writer | null | undefined, code: string, now = Date.now()): void {
  if (!storage || !code) return;
  try {
    storage.setItem(JOIN_INTENT_KEY, JSON.stringify({ code, at: now }));
  } catch {
    /* storage unavailable: the person simply taps Join league on the lobby page */
  }
}

/** True when this exact code was asked for within the last hour. */
export function hasJoinIntent(storage: Reader | null | undefined, code: string, now = Date.now()): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(JOIN_INTENT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { code?: unknown; at?: unknown };
    return parsed.code === code && typeof parsed.at === "number" && now >= parsed.at && now - parsed.at <= JOIN_INTENT_TTL_MS;
  } catch {
    return false;
  }
}

export function clearJoinIntent(storage: Remover | null | undefined): void {
  try {
    storage?.removeItem(JOIN_INTENT_KEY);
  } catch {
    /* ignore */
  }
}

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const rememberJoinIntent = (code: string): void => storeJoinIntent(local(), code);
export const joinIntentFor = (code: string): boolean => hasJoinIntent(local(), code);
export const forgetJoinIntent = (): void => clearJoinIntent(local());
