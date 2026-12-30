import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NextSteps, nextStepHref } from "./NextSteps";

describe("NextSteps", () => {
  it("links each step to its league page with the league name carried along", () => {
    render(<NextSteps steps={["matchup", "waivers", "trade-hub"]} leagueId="123" leagueName="My League" />);
    expect(screen.getByRole("link", { name: /Check your lineup/ })).toHaveAttribute("href", "/matchup/123?name=My%20League");
    expect(screen.getByRole("link", { name: /Find a waiver add/ })).toHaveAttribute("href", "/waivers/123?name=My%20League");
    expect(screen.getByRole("link", { name: /See trade ideas/ })).toHaveAttribute("href", "/trade-hub/123?name=My%20League");
  });

  it("renders nothing without a league", () => {
    const { container } = render(<NextSteps steps={["matchup"]} leagueId="" leagueName="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("links the verdict's Trade Finder, Analyzer and Alerts steps", () => {
    render(<NextSteps steps={["trade-finder", "trade-analyzer", "alerts"]} leagueId="9" leagueName="L" />);
    expect(screen.getByRole("link", { name: /See other packages in Trade Finder/ })).toHaveAttribute("href", "/trade-finder/9?name=L");
    expect(screen.getByRole("link", { name: /Analyze a trade/ })).toHaveAttribute("href", "/trade-analyzer/9?name=L");
    expect(screen.getByRole("link", { name: /See news on your players/ })).toHaveAttribute("href", "/dashboard/9?name=L#alerts");
  });

  it("never offers an imported league a page it cannot open", () => {
    const { container, rerender } = render(<NextSteps steps={["waivers", "trade-hub", "my-team"]} leagueId="espn:1:2026" leagueName="L" />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Review your roster/ })).toBeInTheDocument();
    rerender(<NextSteps steps={["trade-finder", "trade-hub"]} leagueId="espn:1:2026" leagueName="L" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("builds the roster link", () => {
    expect(nextStepHref("my-team", "9", "A B")).toBe("/my-team/9?name=A%20B");
  });
});
