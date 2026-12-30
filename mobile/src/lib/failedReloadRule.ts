/**
 * The one rule for a read that fails after the page already has data: the error screen is for a page with nothing to show.
 * With data on screen a failed re-read leaves the data (and says so with a small "couldn't refresh" note), never swaps the page
 * for an error. Pure so every page and its test share it.
 */
export function showBlockingError(error: string | null | undefined, hasData: boolean): boolean {
  return Boolean(error) && !hasData;
}

/** A failed re-read with data still showing: a note, not a screen. */
export function showRefreshFailedNote(error: string | null | undefined, hasData: boolean): boolean {
  return Boolean(error) && hasData;
}
