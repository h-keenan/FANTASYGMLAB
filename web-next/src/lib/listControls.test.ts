import { describe, expect, it } from "vitest";

import { filtersButtonName, listCountLabel, listEmptyCopy, positionNoun, showMoreLabel } from "./listControls";

describe("listControls", () => {
  it("names the count by position", () => {
    expect(listCountLabel(214)).toBe("214 players");
    expect(listCountLabel(18, "RB")).toBe("18 running backs");
    expect(listCountLabel(1, "RB")).toBe("1 running back");
    expect(listCountLabel(1200, "ALL")).toBe("1,200 players");
    expect(positionNoun("XYZ")).toBe("players");
  });
  it("shows the real number on the show-more button", () => {
    expect(showMoreLabel(25, 190)).toBe("Show 25 more");
    expect(showMoreLabel(25, 7)).toBe("Show 7 more");
    expect(showMoreLabel(25, 0)).toBeNull();
  });
  it("names the filters button", () => {
    expect(filtersButtonName(0)).toBe("Filters");
    expect(filtersButtonName(2)).toBe("Filters, 2 on");
  });
  it("says why nothing was found", () => {
    expect(listEmptyCopy({ query: "Rivrs", position: "RB", filtersOn: 2 })).toEqual({
      title: "No running backs named “Rivrs”",
      body: "Check the spelling, or clear the 2 filters.",
      action: "Clear filters",
    });
    expect(listEmptyCopy({ query: "Rivrs", filtersOn: 0 })).toMatchObject({ title: "No players named “Rivrs”", action: "Clear search" });
    expect(listEmptyCopy({ query: "", position: "WR", filtersOn: 1 })).toMatchObject({ title: "No wide receivers match these filters", action: "Clear filters" });
    expect(listEmptyCopy({ query: " ", filtersOn: 0 }).action).toBeNull();
  });
});
