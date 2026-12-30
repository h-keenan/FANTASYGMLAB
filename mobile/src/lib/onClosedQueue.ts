/**
 * The "run once when the sheet closes" callbacks of every opener (pure, no React). A second player opened over the first
 * must not drop the first opener's callback: each one is held until the sheet closes, then all run once, in opening order.
 */
export interface OnClosedQueue {
  add(callback: (() => void) | undefined | null): void;
  /** Runs and forgets every held callback (a callback added while running waits for the next close). */
  flush(): void;
}

export function createOnClosedQueue(): OnClosedQueue {
  let held: Array<() => void> = [];
  return {
    add(callback) {
      if (callback) held.push(callback);
    },
    flush() {
      const run = held;
      held = [];
      for (const callback of run) callback();
    },
  };
}
