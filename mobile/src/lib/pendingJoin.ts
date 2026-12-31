/**
 * A friend taps an invite link while signed out and joins: signing in swaps the whole navigator, so the join waits here (memory
 * only, never stored on the device, never a birthday) and the invite screen finishes it on the other side. Pure module state.
 */
export interface PendingJoin {
  code: string;
  teamName: string;
  /**
   * Set when the person pressed "Create free account and join" (or "I already have an account") on the Fantasy Sim invite screen: after
   * the account they are joined to that lobby once. Never set by a plain sign-in, so a link opened while signed in joins nobody.
   */
  lobby?: boolean;
}

let pending: PendingJoin | null = null;

export function setPendingJoin(join: PendingJoin): void {
  pending = join;
}

export function peekPendingJoin(): PendingJoin | null {
  return pending;
}

export function takePendingJoin(): PendingJoin | null {
  const taken = pending;
  pending = null;
  return taken;
}
