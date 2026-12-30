// What a person is told when the Watchlist is at its limit (the server answers `at_cap` with the cap). One sentence for every
// screen on both platforms: the player card star, the quick view, and GM Plan's protect checkbox.
// Identical twin: web-next/src/lib and mobile/src/lib.

/** The same sentence in two parts, for a notice that has a title and a body (the app). */
export function watchlistFullNotice(cap: number | null | undefined, action: "adding" | "protecting"): { title: string; body: string } {
  return {
    title: `Watchlist is full (${cap ?? "limit reached"})`,
    body: `Remove a target before ${action} another${action === "protecting" ? " player" : ""}.`,
  };
}

/** "Watchlist is full (3). Remove a target before adding another." `cap` is the number the server sent, if any. */
export function watchlistFullText(cap: number | null | undefined, action: "adding" | "protecting"): string {
  const { title, body } = watchlistFullNotice(cap, action);
  return `${title}. ${body}`;
}
