import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TodayScoreStrip } from "./TodayScoreStrip";

const game = { key: "BUF-NE", away: { code: "NE", score: 17 }, home: { code: "BUF", score: 24 }, status: "Q4 2:11", state: "live" as const };

describe("Today score strip links", () => {
  it("makes each real game a link to its own page, away then home", () => {
    render(<TodayScoreStrip games={[game]} />);
    const link = screen.getByRole("link", { name: /NE at BUF/ });
    expect(link).toHaveAttribute("href", "/nfl-games/NE-BUF");
    expect(link).toHaveTextContent("NE17BUF24Q4 2:11");
  });

  it("leaves the sample league's made-up teams as plain text", () => {
    render(<TodayScoreStrip games={[{ ...game, fictional: true }]} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByTestId("today-strip-game")).toHaveTextContent("NE17BUF24");
  });
});
