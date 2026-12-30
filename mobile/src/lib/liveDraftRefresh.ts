// The words for a live draft board whose refresh fails, the same on the web and the app (identical twin: web-next/src/lib and
// mobile/src/lib). The first failed refresh says so at once, in a quiet strip with Try again; the next good read clears it, and the
// board and the picks already shown stay put the whole time (see lib/loadState.ts).

/** Shown above a board that is on screen when a refresh fails. */
export const LIVE_DRAFT_REFRESH_FAILED = "Couldn't refresh the draft board. Showing the last picks we loaded.";

/** Shown when there is no board yet and the first read fails. */
export const LIVE_DRAFT_LOAD_FAILED = "Couldn't load the draft board.";
