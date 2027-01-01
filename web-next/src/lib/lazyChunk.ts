/**
 * Helpers for code that loads on demand (menus, pop-ups, sheets that only open after a tap).
 *
 * - `loadWithRetry` wraps an `import()` so one dropped connection does not fail the open: it asks again once, then lets the error through.
 * - `openChunk` is for code the person is waiting for. Online and still missing means we released a new version since this page loaded and
 *   the old file is gone, so the page is refreshed once to get the new one. Offline, the error goes to the caller, who says so.
 * - `warmChunks` fetches the chunks once the browser is idle (after a beat, so first paint's own requests go first), so a tap opens
 *   instantly instead of waiting on the network. `warmNow` is the same for a touch/hover start.
 */
const RETRY_DELAY_MS = 400;
const WARM_DELAY_MS = 1500;

export function loadWithRetry<T>(load: () => Promise<T>): () => Promise<T> {
  return () => load().catch(() => new Promise<T>((resolve, reject) => setTimeout(() => load().then(resolve, reject), RETRY_DELAY_MS)));
}

const REFRESHED_KEY = "fd_chunk_refresh_at";
const REFRESH_AGAIN_MS = 60_000;

/** False when the page was refreshed for a missing file just now: never loop. Without storage we cannot know, so we do not refresh. */
function mayRefresh(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(REFRESHED_KEY) ?? 0);
    if (Date.now() - last < REFRESH_AGAIN_MS) return false;
    window.sessionStorage.setItem(REFRESHED_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export const pageRefresh = { run: () => window.location.reload() };

export function openChunk<T>(load: () => Promise<T>): Promise<T> {
  return load().catch((error: unknown) => {
    if (typeof window === "undefined" || navigator.onLine === false || !mayRefresh()) throw error;
    pageRefresh.run();
    return new Promise<T>(() => undefined); // the page is going away
  });
}

/** Start loading now; a failure is ignored here (the real open asks again and reports it). */
export function warmNow(...loads: Array<() => Promise<unknown>>): void {
  for (const load of loads) void load().catch(() => undefined);
}

/** Start loading when the browser is idle after first paint. Returns a function that cancels a load not yet started. */
export function warmChunks(...loads: Array<() => Promise<unknown>>): () => void {
  if (typeof window === "undefined") return () => undefined;
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  let idle: number | undefined;
  const timer = window.setTimeout(() => {
    if (w.requestIdleCallback) idle = w.requestIdleCallback(() => warmNow(...loads), { timeout: 4000 });
    else warmNow(...loads);
  }, WARM_DELAY_MS);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) w.cancelIdleCallback?.(idle);
  };
}
