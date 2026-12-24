import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SimOfferCard } from "@/components/SimOfferCard";
import type { SimInboxItem } from "@/lib/simGame";

vi.mock("@/components/SimGameParts", () => ({ SimTeamLink: () => null, simToneColor: () => "var(--color-accent)" }));
vi.mock("@/components/SimHomeParts", () => ({ SimFaceTile: ({ player }: { player: { name: string } }) => <span>{player.name}</span> }));

const item = {
  id: "o1",
  type: "trade_offer",
  from: { team_id: "7", name: "Rivals" },
  you_give: [{ id: "pick:2027:1:3", kind: "pick", pos: "PICK", season: 2027, round: 1, slot_hint: "early", orig_team_id: "3", orig_team_name: "Me", own: true, name: "pick" }],
  you_get: [{ id: "p9", name: "Ja'Marr Chase", pos: "WR", team: "CIN" }],
  message: "",
  expires_week: 6,
} as unknown as SimInboxItem;

function renderCard(onCounter = vi.fn()) {
  render(<SimOfferCard item={item} week={4} busy={false} canTrade onRespond={vi.fn()} onCounter={onCounter} onOpenPlayer={vi.fn()} />);
  return onCounter;
}

describe("SimOfferCard", () => {
  it("is compact by default with a short pick label, and the toggle expands the details", () => {
    renderCard();
    expect(screen.getByTestId("sim-offer-give-line").textContent).toBe("Give 2027 Round 1 · Early");
    expect(screen.getByTestId("sim-offer-get-line").textContent).toBe("Get J. Chase");
    expect(screen.queryByTestId("sim-offer-details")).toBeNull();
    const toggle = screen.getByTestId("sim-offer-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("sim-offer-details")).toBeTruthy();
    expect(screen.getByTestId("sim-offer-side-give")).toBeTruthy();
  });

  it("Counter hands the offer to the builder", () => {
    const onCounter = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Counter" }));
    expect(onCounter).toHaveBeenCalledWith(item);
  });
});
