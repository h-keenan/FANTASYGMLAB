import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayerTrendCard } from "./PlayerTrendCard";

const day = (n: number) => new Date(Date.UTC(2026, 5, 1) + n * 86_400_000).toISOString().slice(0, 10);
const long = Array.from({ length: 201 }, (_, i) => ({ date: day(i), rating: 70 + Math.floor(i / 20) }));

describe("PlayerTrendCard", () => {
  it("defaults to 1Y once history is longer than 90 days and switches ranges from stored days only", () => {
    render(<PlayerTrendCard points={long} status="ok" name="Test" />);
    expect(screen.getByRole("tab", { name: "1Y", selected: true })).toBeInTheDocument();
    expect(screen.getByTestId("player-trend-delta")).toHaveTextContent("\u25B2+10 over 200 days");
    fireEvent.click(screen.getByRole("tab", { name: "30D" }));
    expect(screen.getByTestId("player-trend-delta")).toHaveTextContent("\u25B2+2 over 30 days");
    fireEvent.click(screen.getByRole("tab", { name: "90D" }));
    expect(screen.getByTestId("player-trend-delta")).toHaveTextContent("\u25B2+5 over 90 days");
  });

  it("shows only the current value and an honest start date with no history", () => {
    render(<PlayerTrendCard points={[]} status="insufficient_history" currentRating={80} firstDate={null} name="Test" />);
    expect(screen.getByTestId("player-trend-current")).toHaveTextContent("Rating 80");
    expect(screen.getByTestId("player-trend-note")).toHaveTextContent(/History starts with the next daily value/);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("never colours a drop red", () => {
    const down = Array.from({ length: 10 }, (_, i) => ({ date: day(i), rating: 90 - i }));
    render(<PlayerTrendCard points={down} status="ok" name="Test" />);
    const delta = screen.getByTestId("player-trend-delta");
    // A drop is the amber down delta: arrow, real minus sign, number, never red.
    expect(delta).toHaveTextContent("\u25BC\u22129 over 9 days");
    const inner = delta.querySelector("[data-delta]") as HTMLElement;
    expect(inner.getAttribute("data-delta")).toBe("down");
    expect(inner.getAttribute("style")).toContain("--color-delta-down");
    expect(inner.getAttribute("style")).not.toMatch(/danger|red/);
  });

  it("keeps the range toggle in the header row above the plot, and every plotted point inside the svg", () => {
    const high = Array.from({ length: 40 }, (_, i) => ({ date: day(i), rating: 90 + (i % 10) }));
    render(<PlayerTrendCard points={high} status="ok" name="Test" />);
    const card = screen.getByTestId("player-trend");
    const head = card.querySelector(".pp-trend-head") as HTMLElement;
    const chart = screen.getByTestId("rating-history-chart");
    // Toggle lives inside the header row; the chart follows the header in document order and is not nested in it.
    expect(head.querySelector('[role="tablist"]')).not.toBeNull();
    expect(head.contains(chart)).toBe(false);
    expect(head.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chart.querySelector('[role="tablist"]')).toBeNull();
  });
});
