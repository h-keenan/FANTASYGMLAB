/**
 * A friend taps an invite link while signed out and joins: signing in swaps the whole navigator, so the join waits here and the invite
 * screen finishes it on the other side. In memory (never a birthday). The one that matters across an app kill is the Fantasy Sim lobby
 * ask ("Create free account and join"): the confirmation mail sends the person away and the app may be ended, so that ask is also kept
 * on the device for one hour, the web twin's window (web-next/src/lib/simJoinIntent.ts). What is kept is the league code and a time,
 * nothing else. It is cleared when used, at sign-out or a change of account (the account purge, key `fd_sim_join_intent`), and when it
 * expires.
 */
export interface PendingJoin {
  code: string;
  teamName: string;
  /**
   * Set when the person pressed "Create free account and join" (or "I already have an account") on the Fantasy Sim invite screen: after
   * the account they are joined to that lobby once. Never set by a plain sign-in, so a link opened while signed in joins nobody.
   */
  lobby?: boolean;
  /** Set by "I already have an account" on a friend's invite: after signing in the invite opens again, and it joins nobody by itself. */
  reopen?: boolean;
}

export const JOIN_INTENT_KEY = 'fd_sim_join_intent';
export const JOIN_INTENT_TTL_MS = 60 * 60 * 1000;

/** Where the ask is kept on the device (the AsyncStorage binding is lib/pendingJoinStorage.ts; tests pass a fake). */
export interface JoinStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}

let pending: PendingJoin | null = null;
let store: JoinStore | null = null;

/** Called once by the AsyncStorage binding. */
export function attachJoinStore(next: JoinStore | null): void {
  store = next;
}

export function setPendingJoin(join: PendingJoin, now = Date.now()): void {
  pending = join;
  if (join.lobby && store) {
    // Code and time only. Best-effort: without it the join simply waits in memory as before.
    void store.set(JSON.stringify({ code: join.code, at: now })).catch(() => undefined);
  }
}

export function peekPendingJoin(): PendingJoin | null {
  return pending;
}

export function takePendingJoin(): PendingJoin | null {
  const taken = pending;
  pending = null;
  if (store) void store.remove().catch(() => undefined);
  return taken;
}

/** Sign-out or a different account: the ask belongs to the person who made it, so memory forgets it too (the purge removes the stored copy). */
export function forgetPendingJoin(): void {
  pending = null;
}

/**
 * After a cold start: bring a stored lobby ask back into memory if it is under an hour old and nothing newer is waiting. An expired or
 * unreadable one is removed. Await this before looking at `peekPendingJoin()` once a session exists.
 */
export async function restorePendingJoin(now = Date.now()): Promise<void> {
  if (!store || pending) return;
  try {
    const raw = await store.get();
    if (!raw) return;
    const parsed = JSON.parse(raw) as { code?: unknown; at?: unknown };
    const fresh = typeof parsed.code === 'string' && parsed.code && typeof parsed.at === 'number' && now >= parsed.at && now - parsed.at <= JOIN_INTENT_TTL_MS;
    if (!fresh) {
      await store.remove();
      return;
    }
    if (!pending) pending = { code: parsed.code as string, teamName: '', lobby: true };
  } catch {
    try {
      await store.remove();
    } catch {
      /* nothing to do */
    }
  }
}
