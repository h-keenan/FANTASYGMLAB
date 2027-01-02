// Twin file: web-next/src/lib/settle.ts and mobile/src/lib/settle.ts stay identical.
//
// "The page settles together": the pure rules behind SettleGate (web components/SettleGate.tsx, app components/SettleGate.tsx).
// A page shows a skeleton of its own shape while the sources that draw the TOP of the page answer, then shows everything at once
// with one fade, so modules never arrive one at a time and push each other around. Pure (no React, no DOM).

/**
 * How long the page waits for its slowest above-the-fold source before it shows what it has anyway.
 * 2 s: long enough that a normal phone connection answers every source inside it (the reveal is then one calm step), short enough
 * that a slow or broken source never holds a page that is otherwise ready. It sits between the 1.5 s "feels slow" line and the
 * 2.5 s "something is wrong" line; whatever is still out keeps its reserved slot and lands in place afterwards.
 */
export const SETTLE_DEADLINE_MS = 2000;

export interface SettleSnapshot {
  /** The gate has mounted, so every child that reports has already had its effect run. */
  open: boolean;
  /** Sources that have reported and not yet answered. */
  pending: number;
  /** Bumps on every change so a subscriber can tell. */
  version: number;
}

/** The registry the gate hands to its children: each module says "I am still waiting" or "I have answered" (data, empty or failed all count). */
export interface SettleStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => SettleSnapshot;
  report: (id: string, answered: boolean) => void;
  drop: (id: string) => void;
  open: () => void;
}

export function createSettleStore(): SettleStore {
  const answers = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  let snapshot: SettleSnapshot = { open: false, pending: 0, version: 0 };
  const refresh = () => {
    let pending = 0;
    for (const answered of answers.values()) if (!answered) pending += 1;
    if (pending === snapshot.pending) return;
    snapshot = { ...snapshot, pending, version: snapshot.version + 1 };
    listeners.forEach((l) => l());
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    report: (id, answered) => {
      if (answers.get(id) === answered) return;
      answers.set(id, answered);
      refresh();
    },
    drop: (id) => {
      if (answers.delete(id)) refresh();
    },
    open: () => {
      if (snapshot.open) return;
      snapshot = { ...snapshot, open: true, version: snapshot.version + 1 };
      listeners.forEach((l) => l());
    },
  };
}

/** True when the page may show: the gate is open, its own sources answered and every reporting module answered. */
export function settleReady(snapshot: SettleSnapshot, ownAnswered: boolean): boolean {
  return snapshot.open && ownAnswered && snapshot.pending === 0;
}
