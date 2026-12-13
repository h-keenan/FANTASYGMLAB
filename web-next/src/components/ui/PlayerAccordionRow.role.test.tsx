import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayerAccordionRow } from "@/components/ui/PlayerAccordionRow";
import { lineupRole } from "@/lib/computedSurface";

const base = { player: { id: "1", name: "Test Wr", position: "WR", team: "SEA", age: 25 }, mode: "desk" as const, value: 3000, open: false, onToggle: () => {} };

describe("PlayerAccordionRow rank chip and role chip", () => {
  it("shows the position rank as a neutral label (no grade) and ppg in the meta line", () => {
    render(<PlayerAccordionRow {...base} positionRank={45} ppg={10.04} />);
    const chip = screen.getByTestId("row-rank-chip");
    expect(chip.textContent).toBe("WR45");
    expect(chip.hasAttribute("data-grade")).toBe(false);
    expect(document.body.textContent).toContain("10.0 ppg");
  });

  it("renders the lineup role chip with its tone, and nothing without lineup data", () => {
    const { rerender } = render(<PlayerAccordionRow {...base} role={lineupRole({ slot: "FLEX", suggested_starter: true })} />);
    expect(screen.getByTestId("row-role-chip").textContent).toBe("Flex");
    rerender(<PlayerAccordionRow {...base} role={lineupRole({ slot: "BENCH", suggested_starter: false })} />);
    expect(screen.getByTestId("row-role-chip").textContent).toBe("Depth");
    rerender(<PlayerAccordionRow {...base} role={null} />);
    expect(screen.queryByTestId("row-role-chip")).toBeNull();
  });
});
