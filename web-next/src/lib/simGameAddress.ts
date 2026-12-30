/**
 * Where the open Fantasy Sim game lives in the address (?game=<id>), as one decision per change of the open game.
 *
 * - A game opens from the hub with nothing in the address: push one entry, so the browser's Back returns to the hub.
 * - A game that is already in the address (a link that arrived with it, or the entry we pushed) changes nothing.
 * - A game that replaces another (or a quickstart / one open under a pop-up's history entries) rewrites the address in place:
 *   an extra entry there could not be undone cleanly.
 * - Leaving the game with the page's own buttons pops the entry we pushed (history.back), or, when the link arrived with
 *   ?game=, just clears the parameter in place. It never pushes, so Back and Forward cannot loop.
 */
export type SimGameAddressStep =
  | { kind: "none" }
  | { kind: "push"; url: string }
  | { kind: "replace"; url: string; clearsPushed: boolean }
  | { kind: "back" };

export function simGameAddressStep(input: {
  /** The game that was open before this change ("" for none) and the one open now. */
  prevOpen: string;
  open: string;
  /** The page's current full address. */
  address: string;
  /** Whether the entry for the open game was pushed by us (and is still the current one). */
  pushedByUs: boolean;
  /** The page's pop-up history entries are on top of the stack: never push over them. */
  overlayEntries: boolean;
}): SimGameAddressStep {
  const url = new URL(input.address, "https://fantasydesk.invalid");
  const inAddress = url.searchParams.get("game") ?? "";
  const relative = (u: URL) => `${u.pathname}${u.search}${u.hash}`;
  if (input.open) {
    if (inAddress === input.open) return { kind: "none" };
    const quick = url.searchParams.has("quickstart");
    url.searchParams.set("game", input.open);
    url.searchParams.delete("quickstart");
    if (!inAddress && !quick && !input.overlayEntries) return { kind: "push", url: relative(url) };
    return { kind: "replace", url: relative(url), clearsPushed: !inAddress };
  }
  // Left the game: only when the address still names the game we just left (a browser Back already cleared it).
  if (!input.prevOpen || inAddress !== input.prevOpen) return { kind: "none" };
  if (input.pushedByUs) return { kind: "back" };
  url.searchParams.delete("game");
  return { kind: "replace", url: relative(url), clearsPushed: true };
}

/**
 * The history state to hand to pushState / replaceState when the address changes. Next.js marks its own entries with `__NA` and,
 * when it sees that marker in the state it is given, treats the call as its own and does NOT update useSearchParams. Passing the
 * current state through as it is would therefore leave the page believing the old address. Without the marker Next applies the
 * address and puts its own keys back; anything else on the entry (the pop-ups' marker) is kept.
 */
export function addressHistoryState(state: unknown): Record<string, unknown> | null {
  if (!state || typeof state !== "object") return null;
  const custom = Object.fromEntries(Object.entries(state).filter(([key]) => key !== "_N" && !key.startsWith("__")));
  return Object.keys(custom).length > 0 ? custom : null;
}
