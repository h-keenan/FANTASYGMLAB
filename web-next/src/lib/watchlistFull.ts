// What a person is told when the Watchlist is at its limit (the server answers `at_cap` with the cap). One sentence for every
// screen on both platforms: the player card star, the quick view, and GM Plan's protect checkbox.
// Identical twin: web-next/src/lib and mobile/src/lib.

export const WATCHLIST_FULL_TITLE = "Watchlist is full";

/** "Watchlist is full (3). Remove a target before adding another." `cap` is the number the server sent, if any. */
export function watchlistFullText(cap: number | null | undefined, action: "adding" | "protecting"): string {
  const limit = cap ?? "limit reached";
  return `${WATCHLIST_FULL_TITLE} (${limit}). Remove a target before ${action} another${action === "protecting" ? " player" : ""}.`;
}
