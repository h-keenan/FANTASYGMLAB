/**
 * A person opens a friend link (fantasygmlab://friends/add/TOKEN) while signed out: signing in swaps the whole navigator, so the add waits
 * here (memory only, never stored on the device) and the add screen finishes it on the other side. Pure module state, like pendingJoin.ts.
 */
let pending: string | null = null;

export function setPendingFriendAdd(token: string): void {
  pending = token;
}

export function peekPendingFriendAdd(): string | null {
  return pending;
}

export function takePendingFriendAdd(): string | null {
  const taken = pending;
  pending = null;
  return taken;
}
