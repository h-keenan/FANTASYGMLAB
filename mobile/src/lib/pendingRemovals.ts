// Rows removed on screen whose server answer a reload might still contradict (pure; the node tests share it).
//
// A removal is instant with an Undo window, then committed to the server. A list read that was already on its way when the
// row was removed describes the world BEFORE the removal, so it must not bring the row back, not while the removal is pending
// and not after it commits. Only a read that STARTED after the commit may be trusted about that row. A counter orders the events
// (no clock), so the rule is exact and testable.

export interface PendingRemovals {
  /** Call when a list read starts; pass the result to isHidden for that read's rows. */
  mark: () => number;
  /** The row was removed on screen (Undo window open or commit running). */
  remove: (id: string) => void;
  /** The server accepted the removal. */
  committed: (id: string) => void;
  /** The removal was undone or failed: the row is back. */
  restore: (id: string) => void;
  /** Should a row of the read that started at `startedAt` stay out of the list? */
  isHidden: (id: string, startedAt: number) => boolean;
}

export function createPendingRemovals(): PendingRemovals {
  let counter = 0;
  const pending = new Set<string>();
  const committedAt = new Map<string, number>();
  return {
    mark: () => ++counter,
    remove(id) {
      pending.add(id);
      committedAt.delete(id);
    },
    committed(id) {
      pending.delete(id);
      committedAt.set(id, ++counter);
    },
    restore(id) {
      pending.delete(id);
      committedAt.delete(id);
    },
    isHidden(id, startedAt) {
      if (pending.has(id)) return true;
      const at = committedAt.get(id);
      return at !== undefined && at > startedAt;
    },
  };
}
