import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BadgeLegendSheet, PlayerBadge, PlayerBadges, SymbolKeyTap } from "./PlayerBadge";

describe("PlayerBadge", () => {
  it("draws a glyph, names it for screen readers and keeps the full word out of the visible text", () => {
    render(<PlayerBadge kind="rookie" />);
    const badge = screen.getByRole("img", { name: "Rookie" });
    expect(badge).toHaveAttribute("title", "Rookie");
    expect(badge).toHaveTextContent("R");
    expect(badge).not.toHaveTextContent("Rookie");
  });
  it("shows the detail only when asked (quick view), and always names it", () => {
    const { rerender } = render(<PlayerBadge kind="out" detail="2 wks" />);
    expect(screen.getByRole("img", { name: "Out: 2 wks" })).not.toHaveTextContent("wks");
    rerender(<PlayerBadge kind="out" detail="2 wks" showDetail />);
    expect(screen.getByRole("img", { name: "Out: 2 wks" })).toHaveTextContent("2 wks");
  });
  it("suppresses a kind, caps the strip and folds the rest into +n", () => {
    render(<PlayerBadges badges={[{ kind: "rookie" }, { kind: "ir" }, { kind: "taxi" }, { kind: "fa" }, { kind: "bench" }]} suppress={["rookie"]} max={2} />);
    const strip = screen.getByTestId("player-badges");
    expect(strip.querySelectorAll("[data-badge]")).toHaveLength(2);
    expect(screen.queryByRole("img", { name: "Rookie" })).toBeNull();
    expect(strip).toHaveTextContent("+2");
    expect(strip).toHaveAttribute("aria-label", expect.stringContaining("plus 2 more"));
  });
  it("renders nothing when every badge is suppressed", () => {
    const { container } = render(<PlayerBadges badges={[{ kind: "rookie" }]} suppress={["rookie"]} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("tapping a badge opens the key scrolled to that symbol and highlights it", () => {
    render(<PlayerBadges badges={[{ kind: "questionable" }]} />);
    const tap = screen.getByRole("button", { name: "Questionable. What this symbol means" });
    fireEvent.click(tap);
    const entry = document.getElementById("badge-key-questionable");
    expect(entry).toHaveAttribute("data-highlight", "true");
    expect(entry).toHaveAttribute("aria-current", "true");
    expect(document.querySelectorAll("[data-highlight]")).toHaveLength(1);
  });
  it("is keyboard accessible: Enter and Space open the key", () => {
    render(<PlayerBadge kind="rookie" />);
    const tap = screen.getByRole("button", { name: "Rookie. What this symbol means" });
    fireEvent.keyDown(tap, { key: " " });
    expect(document.getElementById("badge-key-rookie")).toHaveAttribute("data-highlight", "true");
  });
  it("Enter opens the key", () => {
    render(<PlayerBadge kind="ir" />);
    fireEvent.keyDown(screen.getByRole("button", { name: /Injured reserve/ }), { key: "Enter" });
    expect(screen.getByTestId("badge-legend")).toBeInTheDocument();
  });
  it("a chip inside a tappable row does not trigger the row action", () => {
    let rowTaps = 0;
    render(
      <div onClick={() => (rowTaps += 1)} onKeyDown={() => (rowTaps += 1)}>
        <PlayerBadge kind="taxi" />
      </div>,
    );
    const tap = screen.getByRole("button", { name: /Taxi squad/ });
    fireEvent.click(tap);
    fireEvent.keyDown(tap, { key: "Enter" });
    // Clicks inside the opened key must not reach the row either.
    fireEvent.click(screen.getByTestId("badge-legend"));
    expect(rowTaps).toBe(0);
  });
  it("the key has the F entry, Fill-in starter, and a tapped F highlights it", () => {
    render(<PlayerBadge kind="fillin" />);
    fireEvent.click(screen.getByRole("button", { name: "Fill-in starter. What this symbol means" }));
    const entry = document.getElementById("badge-key-fillin")!;
    expect(entry).toHaveAttribute("data-highlight", "true");
    expect(entry).toHaveTextContent("F");
    expect(entry).toHaveTextContent("Fill-in starter");
  });
  it("the position pill has a key entry too", () => {
    render(<SymbolKeyTap id="position" label="Position"><span>WR</span></SymbolKeyTap>);
    fireEvent.click(screen.getByRole("button", { name: "Position. What this symbol means" }));
    expect(document.getElementById("badge-key-position")).toHaveAttribute("data-highlight", "true");
  });
  it("the legend sheet explains every symbol", () => {
    render(<BadgeLegendSheet open onClose={() => {}} />);
    expect(screen.getByTestId("badge-legend").querySelectorAll("[data-testid=legend-badge]").length).toBeGreaterThanOrEqual(17);
    expect(screen.getByText("Rookie: first NFL season.")).toBeInTheDocument();
  });
});
