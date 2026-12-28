import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/PlayerOpenContext", async (orig) => ({ ...(await orig<object>()) }));

import { TodayLineupList } from "./TodayLineupList";
import { TodayScoreStrip } from "./TodayScoreStrip";

describe("Today day parts", () => {
  it("score strip shows each game with scores and status, and nothing without games", () => {
    const { container, rerender } = render(<TodayScoreStrip games={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<TodayScoreStrip games={[{ key: "BUF-NE", away: { code: "NE", score: 17 }, home: { code: "BUF", score: 24 }, status: "Q4 2:11", state: "live" }]} />);
    expect(screen.getAllByTestId("today-strip-game")).toHaveLength(1);
    expect(screen.getByTestId("today-strip-game")).toHaveTextContent("NE17BUF24Q4 2:11");
  });
  it("lineup list shows J. Surname in full with points or projection", () => {
    render(<TodayLineupList rows={[{ key: "a", playerId: "1", name: "J. Allen", position: "QB", team: "BUF", slot: "QB", sub: "vs NE", value: "21.8", valueKind: "points", injury: null }]} />);
    const row = screen.getByTestId("today-lineup-row");
    expect(row).toHaveTextContent("J. Allen");
    expect(row).toHaveTextContent("21.8");
    expect(row).toHaveTextContent("points");
  });
});
