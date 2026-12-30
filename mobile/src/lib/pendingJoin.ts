/**
 * A friend taps an invite link while signed out and joins: signing in swaps the whole navigator, so the join waits here (memory
 * only, never stored on the device, never a birthday) and the invite screen finishes it on the other side. Pure module state.
 */
export interface PendingJoin {
  code: string;
  teamName: string;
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
