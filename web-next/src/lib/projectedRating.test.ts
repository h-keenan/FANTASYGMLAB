import { describe, expect, it } from "vitest";
import { projectedRatingLabel, projectedRatingNote } from "@/lib/collegeScoutingPresentation";
import type { ProjectedRating } from "@/lib/api";

const rating: ProjectedRating = {
  value: 72,
  projected: true,
  label: "Projected",
  basis: "college_production",
  confidence: "medium",
  components: { production: 70 },
  formula_version: 1,
};

describe("projected rating labels", () => {
  it("always says Projected and hides when there is no rating", () => {
    expect(projectedRatingLabel(rating)).toBe("Projected 72");
    expect(projectedRatingLabel(null)).toBeNull();
    expect(projectedRatingLabel(undefined)).toBeNull();
  });
  it("note says it is not a verified grade and has no em-dash", () => {
    const note = projectedRatingNote(rating);
    expect(note).toContain("Not a verified grade");
    expect(note).not.toContain("—");
  });
});
