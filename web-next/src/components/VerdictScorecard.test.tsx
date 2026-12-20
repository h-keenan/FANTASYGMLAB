import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { VerdictScorecardView } from "@/components/VerdictScorecard";
import type { VerdictScorecard } from "@/lib/verdictScorecard";

const card: VerdictScorecard = {
  ok: true,
  min_sample: 5,
  overall: { n: 11, right: 5, wrong: 2, hit_rate: 5 / 7, reliability: "early", first_date: "2026-09-01", last_date: "2026-11-01" },
  types: [
    { kind: "start_sit", label: "Start or sit", n: 7, right: 5, wrong: 2, even: 0, hit_rate: 5 / 7, reliability: "early", first_date: "2026-09-01", last_date: "2026-11-01" },
    { kind: "waiver_add", label: "Waiver adds", n: 4, right: 3, wrong: 1, even: 0, hit_rate: null, reliability: "too_early", first_date: null, last_date: null },
    { kind: "trade_idea", label: "Trades", n: 0, right: 0, wrong: 0, even: 0, hit_rate: null, reliability: "too_early", first_date: null, last_date: null },
  ],
};

describe("VerdictScorecardView", () => {
  it("shows the rate and sample, and says too early plainly for a small type", () => {
    render(<VerdictScorecardView card={card} />);
    expect(screen.getByTestId("verdict-scorecard")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(screen.getAllByText(/71% right/).length).toBeGreaterThan(0);
    expect(screen.getByText("5 of 7 right (71%)")).toBeTruthy();
    expect(screen.getByText("4 graded, too early for a rate")).toBeTruthy();
    expect(screen.queryByText("Trades")).toBeNull();
    expect(screen.getByText("Graded calls from Sep 1, 2026 to Nov 1, 2026")).toBeTruthy();
  });
});
