import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RecapCard } from "./RecapCard";
import { recapCardModel } from "@/lib/recapCard";
import { vi } from "vitest";

const rows = [1, 2, 3, 4].map((n) => ({ key: `k${n}`, label: `Label ${n}`, value: `Value ${n}`, sub: n === 1 ? "pts" : null }));

describe("RecapCard", () => {
  it("draws the kicker, a badge and exactly three rows, with the rest behind More", () => {
    render(<RecapCard model={recapCardModel({ kicker: "DRAFT RECAP", badge: "A-", rows })} />);
    expect(screen.getByText("DRAFT RECAP")).toBeInTheDocument();
    expect(screen.getByTestId("recap-card-badge")).toHaveTextContent("A-");
    expect(screen.getAllByTestId("recap-card-row")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "More (1)" }));
    expect(screen.getAllByTestId("recap-card-row")).toHaveLength(4);
    expect(screen.getByText("Value 4")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/--color-action|--color-premium/);
  });
  it("has no More button when there are three rows or fewer", () => {
    render(<RecapCard model={recapCardModel({ kicker: "K", rows: rows.slice(0, 3) })} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("a row with an opener is one labelled button with a chevron; plain rows stay text", () => {
    const onOpen = vi.fn();
    render(<RecapCard model={recapCardModel({ kicker: "AROUND THE LEAGUE", rows: [{ key: "a", label: "Closest game", value: "Goats beat Brigade by 7.0", onOpen, openLabel: "Closest game. Goats beat Brigade by 7.0. Open matchup" }, { key: "b", label: "Trade", value: "A traded B" }] })} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName("Closest game. Goats beat Brigade by 7.0. Open matchup");
    expect(buttons[0]).toHaveAttribute("data-story-interactive");
    fireEvent.click(buttons[0]);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
