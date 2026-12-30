/**
 * The one rule for a screen that loads and then refreshes (app and web, byte-identical twin): a failed refresh must never replace
 * data already on screen. Four states: loading (nothing yet), ready (data, `refreshFailed` false), ready with `refreshFailed`
 * (the data stays, a small "could not refresh, Retry" strip shows) and error, which only happens when there is nothing to show.
 * A changed subject (another filter, another player) is a new load: `loadReset` drops the old data so its rows are never shown as
 * the new subject's.
 */
export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T; refreshFailed: boolean }
  | { status: 'error'; message: string };

export const LOAD_LOADING: LoadState<never> = { status: 'loading' };

/** The read finished: show it and clear any earlier refresh failure. */
export function loadSucceeded<T>(data: T): LoadState<T> {
  return { status: 'ready', data, refreshFailed: false };
}

/** The read failed: keep what is on screen and flag it; only with nothing to show is it an error. */
export function loadFailed<T>(state: LoadState<T>, message: string): LoadState<T> {
  if (state.status === 'ready') return state.refreshFailed ? state : { ...state, refreshFailed: true };
  return { status: 'error', message };
}

/** Retry tapped: with data on screen keep it (and hide the strip while it runs); otherwise back to loading. */
export function loadRetrying<T>(state: LoadState<T>): LoadState<T> {
  if (state.status === 'ready') return state.refreshFailed ? { ...state, refreshFailed: false } : state;
  return { status: 'loading' };
}

/** The subject changed (new filter, new player): the old data is not this subject's, so start over. */
export function loadReset<T>(): LoadState<T> {
  return { status: 'loading' };
}

export function loadData<T>(state: LoadState<T>): T | null {
  return state.status === 'ready' ? state.data : null;
}

/** The copy on the inline strip, one wording for every screen. */
export const REFRESH_FAILED_TEXT = "Couldn't refresh. Showing what we last loaded.";
export const REFRESH_FAILED_RETRY = 'Try again';
