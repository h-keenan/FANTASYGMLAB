import { describe, expect, it } from "vitest";

import { watchlistFullText } from "./watchlistFull";

describe("watchlistFullText", () => {
  it("names the cap and the action", () => {
    expect(watchlistFullText(3, "protecting")).toBe("Watchlist is full (3). Remove a target before protecting another player.");
    expect(watchlistFullText(null, "adding")).toBe("Watchlist is full (limit reached). Remove a target before adding another.");
  });
});
