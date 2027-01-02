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
  it("shows both sides as one trade card, you get first, with the short pick label and no value", () => {
    renderCard();
    const sides = screen.getAllByTestId(/^trade-side-you-/);
    expect(sides.map((n) => n.getAttribute("data-side"))).toEqual(["get", "send"]);
    expect(screen.getByTestId("trade-side-you-get")).toHaveTextContent("Ja'Marr Chase");
    expect(screen.getByTestId("trade-side-you-send")).toHaveTextContent("2027 Round 1 \u00b7 Early");
    // The sim hides trade value: no verdict, no value line, no totals.
    expect(screen.queryByTestId("trade-card-title")).toBeNull();
    expect(screen.queryByTestId("trade-card-value")).toBeNull();
    expect(screen.queryByTestId("trade-side-total")).toBeNull();
    expect(screen.getByTestId("trade-card-meta")).toHaveTextContent("Expires in 2 weeks");
    for (const name of ["Accept", "Counter", "Decline"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("Counter hands the offer to the builder", () => {
    const onCounter = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Counter" }));
    expect(onCounter).toHaveBeenCalledWith(item);
  });

  it("an offer made in a draft says when it ends, and once a pick in it is used Accept and Counter stop but Decline clears it", () => {
    const open = { ...item, draft: { kind: "up", open: true, ended: null, ended_text: null, ends_text: "This offer ends when one of its picks is used, or when the draft ends." } } as unknown as SimInboxItem;
    const { unmount } = render(<SimOfferCard item={open} week={4} busy={false} canTrade onRespond={vi.fn()} onCounter={vi.fn()} onOpenPlayer={vi.fn()} />);
    expect(screen.getByTestId("sim-offer-draft-note")).toHaveTextContent("ends when one of its picks is used");
    expect((screen.getByRole("button", { name: "Accept" }) as HTMLButtonElement).disabled).toBe(false);
    unmount();
    const ended = { ...item, draft: { kind: "up", open: false, ended: "pick_used", ended_text: "This offer ended: one of its picks was used.", ends_text: "x" } } as unknown as SimInboxItem;
    render(<SimOfferCard item={ended} week={4} busy={false} canTrade onRespond={vi.fn()} onCounter={vi.fn()} onOpenPlayer={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("This offer ended: one of its picks was used.");
    expect((screen.getByRole("button", { name: "Accept" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Counter" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Decline" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
