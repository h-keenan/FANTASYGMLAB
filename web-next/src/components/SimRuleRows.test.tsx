import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RuleRows } from "./SimRuleRows";

const ROWS = [
  { key: "playoff_teams", glyph: "trophy" as const, label: "Playoffs", value: "6 teams", detail: "" },
  { key: "waiver", glyph: "waiver" as const, label: "Waivers", value: "Bidding (FAAB)", detail: "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins" },
  { key: "starts", glyph: "calendar" as const, label: "Starts", value: "When the commissioner starts it, or by itself a day after the league starts, whichever comes first", detail: "" },
];

describe("RuleRows", () => {
  it("draws a glyph, a short name and a short value for every row, with the glyph hidden from screen readers", () => {
    render(<RuleRows rows={ROWS} ariaLabel="League settings" testId="rows" />);
    const list = screen.getByTestId("rows");
    expect(list).toHaveTextContent("Playoffs6 teams");
    expect(list).toHaveTextContent("WaiversBidding (FAAB)");
    expect(within(list).getAllByTestId("glyph-chip")).toHaveLength(3);
    for (const chip of within(list).getAllByTestId("glyph-chip")) expect(chip).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("list", { name: "League settings" })).toBe(list);
  });

  it("opens the server's sentence only for the row that has one, and says so to assistive tech", () => {
    render(<RuleRows rows={ROWS} ariaLabel="League settings" />);
    expect(screen.queryByTestId("rule-detail-waiver")).toBeNull();
    const toggle = screen.getByTestId("rule-row-waiver-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAccessibleName("Waivers: Bidding (FAAB). Show details");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("rule-detail-waiver")).toHaveTextContent("a budget of 100 a season, the highest hidden bid wins");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    // A row whose value already says it all is a plain line, not a button.
    expect(screen.queryByTestId("rule-row-playoff_teams-toggle")).toBeNull();
  });

  it("lets a long value wrap instead of cutting it off", () => {
    render(<RuleRows rows={ROWS} ariaLabel="League settings" />);
    const value = within(screen.getByTestId("rule-row-starts")).getByTestId("expand-value");
    expect(value.className).toContain("break-words");
    expect(value.className).not.toContain("whitespace-nowrap");
    expect(value.className).not.toContain("truncate");
    expect(value).toHaveTextContent("whichever comes first");
  });

  it("draws nothing for no rows", () => {
    const { container } = render(<RuleRows rows={[]} ariaLabel="x" />);
    expect(container).toBeEmptyDOMElement();
  });
});
