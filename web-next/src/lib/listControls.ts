// Twin file: web-next/src/lib/listControls.ts and mobile/src/lib/listControls.ts stay byte-identical.
//
// Module 8 (lists, filters and search): the words every player list uses, so the count line, the end-of-list button, the
// Filters button and the "nothing found" card read the same on every page and both platforms.

const POSITION_NOUNS: Record<string, { one: string; many: string }> = {
  QB: { one: "quarterback", many: "quarterbacks" },
  RB: { one: "running back", many: "running backs" },
  WR: { one: "wide receiver", many: "wide receivers" },
  TE: { one: "tight end", many: "tight ends" },
  K: { one: "kicker", many: "kickers" },
  DEF: { one: "defense", many: "defenses" },
  DST: { one: "defense", many: "defenses" },
  FLEX: { one: "flex player", many: "flex players" },
  DL: { one: "defensive lineman", many: "defensive linemen" },
  LB: { one: "linebacker", many: "linebackers" },
  DB: { one: "defensive back", many: "defensive backs" },
  PICKS: { one: "pick", many: "picks" },
};

const ANY_POSITIONS = new Set(["", "ALL", "ANY"]);

/** The plural name for a position filter ("running backs"), or "players" when no position is chosen or the position is not known. */
export function positionNoun(position: string | null | undefined, count = 2): string {
  const key = (position ?? "").trim().toUpperCase();
  if (ANY_POSITIONS.has(key)) return count === 1 ? "player" : "players";
  const noun = POSITION_NOUNS[key];
  if (!noun) return count === 1 ? "player" : "players";
  return count === 1 ? noun.one : noun.many;
}

/** The count line above a list: "214 players", "18 running backs", "1 running back". */
export function listCountLabel(count: number, position?: string | null): string {
  return `${count.toLocaleString("en-US")} ${positionNoun(position, count)}`;
}

/** The end-of-list button: "Show 25 more", with the real number (the smaller of a page and what is left). Null when nothing is left. */
export function showMoreLabel(pageSize: number, remaining: number): string | null {
  const next = Math.min(Math.floor(pageSize), Math.floor(remaining));
  return next > 0 ? `Show ${next} more` : null;
}

/** Accessible name of the round Filters button. */
export function filtersButtonName(count: number): string {
  return count > 0 ? `Filters, ${count} on` : "Filters";
}

export type ListEmptyCopy = {
  title: string;
  body: string;
  /** What the button says, or null when there is nothing to clear. */
  action: "Clear filters" | "Clear search" | null;
};

/**
 * The "nothing found" card for a list that HAS data but no match (a load failure and a list with no data at all are different
 * states and have their own copy). `filtersOn` counts every narrowing choice except the search text: the position and each filter chip.
 */
export function listEmptyCopy({ query, position, filtersOn }: { query: string; position?: string | null; filtersOn: number }): ListEmptyCopy {
  const text = query.trim();
  const noun = positionNoun(position);
  if (text) {
    return {
      title: `No ${noun} named “${text}”`,
      body: filtersOn > 0 ? `Check the spelling, or clear the ${filtersOn === 1 ? "filter" : `${filtersOn} filters`}.` : "Check the spelling.",
      action: filtersOn > 0 ? "Clear filters" : "Clear search",
    };
  }
  if (filtersOn > 0) return { title: `No ${noun} match these filters`, body: "Try fewer filters.", action: "Clear filters" };
  return { title: `No ${noun} to show`, body: "Nothing matches right now.", action: null };
}
