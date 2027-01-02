import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DRAFT_TRADE_WORDS, SimDraftTrade } from "@/components/SimDraftTrade";
import type { SimCtx } from "@/components/SimGameParts";
import type { SimDraftState } from "@/lib/simGame";

vi.mock("@/components/SimGameTrades", () => ({ SimTradesTab: () => <div data-testid="trades-tab" /> }));

const ctx = {} as unknown as SimCtx;
const draft = (isYou: boolean) =>
  ({ status: "in_progress", on_the_clock: { team_id: "3", name: "Harbor Hawks", is_you: isYou }, trade: { open: true, rules: "The pick on the clock stays out of a deal." } }) as unknown as SimDraftState;

describe("SimDraftTrade", () => {
  it("keeps the clock and the rules in view above the offers and the builder", () => {
    render(<SimDraftTrade ctx={ctx} draft={draft(false)} clockLine="On the clock: Harbor Hawks. You pick in 4 picks." onGoToPick={vi.fn()} />);
    expect(screen.getByTestId("draft-trade-clock")).toHaveTextContent("On the clock: Harbor Hawks");
    expect(screen.getByTestId("draft-trade-clock")).toHaveTextContent("stays out of a deal");
    expect(screen.getByTestId("trades-tab")).toBeTruthy();
    expect(screen.queryByRole("button", { name: DRAFT_TRADE_WORDS.goToPick })).toBeNull();
  });

  it("takes you to the pick when your turn comes", () => {
    const go = vi.fn();
    render(<SimDraftTrade ctx={ctx} draft={draft(true)} clockLine="You are on the clock 0:30" onGoToPick={go} />);
    expect(screen.getByTestId("draft-trade-clock")).toHaveTextContent("You are on the clock 0:30");
    fireEvent.click(screen.getByRole("button", { name: DRAFT_TRADE_WORDS.goToPick }));
    expect(go).toHaveBeenCalled();
  });

  it("leaves the clock out on a computer, where the clock card is already on the page", () => {
    render(<SimDraftTrade ctx={ctx} draft={draft(true)} clockLine={null} onGoToPick={vi.fn()} />);
    expect(screen.getByTestId("draft-trade-clock")).toHaveTextContent("stays out of a deal");
    expect(screen.queryByRole("button", { name: DRAFT_TRADE_WORDS.goToPick })).toBeNull();
  });
});
