// Saves a draft queue to the server, one request at a time and always the newest queue last (pure, no React; the node tests share it).
//
// The server's auto-pick reads the saved queue, so what is on screen and what is saved must not drift apart silently:
//   - only one save is in flight; an edit made meanwhile waits for it, then the newest queue is sent;
//   - an answer marks saved the queue THAT request carried, never the newest one, so a late answer for an older queue cannot make a
//     newer queue look saved;
//   - a failed save is tried again a few times (a new edit starts over), then the state is "failed" until the person taps Retry;
//   - dispose() clears every timer and ignores any answer still on its way.

export type QueueSaveStatus = 'saved' | 'saving' | 'failed';

export interface QueueSaverOptions {
  /** Sends the queue; resolves true when the server took it, false (or rejects) when it did not. */
  send: (ids: string[]) => Promise<boolean>;
  onStatus: (status: QueueSaveStatus) => void;
  /** Wait after an edit before saving (default 500 ms). */
  debounceMs?: number;
  /** Wait before an automatic retry (default 4000 ms). */
  retryMs?: number;
  /** Most automatic tries for one queue, the first included (default 3). */
  maxTries?: number;
}

export interface QueueSaver {
  /** The server has this queue (first read, or a re-read with no unsaved edit). */
  markSaved(ids: readonly string[]): void;
  /** The queue on screen changed. */
  request(ids: readonly string[]): void;
  /** The person asks to try again after the automatic tries ran out. */
  retry(): void;
  /** True while the queue on screen is not the queue the server holds. */
  hasUnsaved(): boolean;
  status(): QueueSaveStatus;
  dispose(): void;
}

const keyOf = (ids: readonly string[]) => ids.join(',');

export function createQueueSaver(options: QueueSaverOptions): QueueSaver {
  const { send, onStatus, debounceMs = 500, retryMs = 4000, maxTries = 3 } = options;
  let savedKey = '';
  let wantIds: string[] = [];
  let wantKey = '';
  let inFlight = false;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let current: QueueSaveStatus = 'saved';

  const setStatus = (next: QueueSaveStatus) => {
    if (next === current) return;
    current = next;
    onStatus(next);
  };
  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (ms: number) => {
    clearTimer();
    timer = setTimeout(pump, ms);
  };

  function pump() {
    timer = undefined;
    if (disposed || inFlight) return;
    if (wantKey === savedKey) {
      tries = 0;
      setStatus('saved');
      return;
    }
    const sentIds = wantIds;
    const sentKey = wantKey;
    inFlight = true;
    tries += 1;
    setStatus('saving');
    let result: Promise<boolean>;
    try {
      result = Promise.resolve(send(sentIds));
    } catch {
      result = Promise.resolve(false);
    }
    void result
      .catch(() => false)
      .then((ok) => {
        inFlight = false;
        if (disposed) return;
        if (ok) {
          savedKey = sentKey;
          tries = 0;
          if (wantKey === savedKey) setStatus('saved');
          else schedule(debounceMs);
          return;
        }
        if (wantKey !== sentKey) {
          // A newer queue is waiting: it starts over.
          tries = 0;
          schedule(debounceMs);
        } else if (tries < maxTries) schedule(retryMs);
        else setStatus('failed');
      });
  }

  return {
    markSaved(ids) {
      savedKey = keyOf(ids);
      wantIds = [...ids];
      wantKey = savedKey;
      tries = 0;
      clearTimer();
      if (!inFlight) setStatus('saved');
    },
    request(ids) {
      wantIds = [...ids];
      wantKey = keyOf(ids);
      tries = 0;
      if (wantKey === savedKey && !inFlight) {
        clearTimer();
        setStatus('saved');
        return;
      }
      setStatus('saving');
      if (!inFlight) schedule(debounceMs);
    },
    retry() {
      if (disposed || current !== 'failed') return;
      tries = 0;
      clearTimer();
      pump();
    },
    hasUnsaved: () => wantKey !== savedKey,
    status: () => current,
    dispose() {
      disposed = true;
      clearTimer();
    },
  };
}
