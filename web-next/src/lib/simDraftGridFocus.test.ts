import { describe, expect, it } from "vitest";

import { simDraftGridFocus } from "./simDraft";

const cell = (round: number, teamId: string, pickNo: number | null) => ({ round, teamId, pickNo, pick: null });

describe("simDraftGridFocus", () => {
  it("finds the row and column of the pick on the clock", () => {
    const grid = { rows: [[cell(1, "a", 1), cell(1, "b", 2)], [cell(2, "a", 4), cell(2, "b", 3)]] };
    expect(simDraftGridFocus(grid, 3)).toEqual({ row: 1, col: 1 });
    expect(simDraftGridFocus(grid, 1)).toEqual({ row: 0, col: 0 });
  });
  it("gives null for a pick that is not on the grid, or no pick", () => {
    const grid = { rows: [[cell(1, "a", 1)]] };
    expect(simDraftGridFocus(grid, 9)).toBeNull();
    expect(simDraftGridFocus(grid, null)).toBeNull();
  });
});
