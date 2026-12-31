import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SeasonWrapped, SeasonWrappedLauncher } from "@/components/SeasonWrapped";
import { overlayStack } from "@/lib/overlayStack";
import type { WrappedDeck } from "@/lib/wrapped";

vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: ({ name }: { name?: string }) => <span data-testid="avatar">{name}</span> }));
vi.mock("@/lib/useShareImage", () => ({ useShareImage: () => ({ onClick: vi.fn(), busy: false, label: (l: string) => l, status: null }) }));

const P = { id: "1", headshot_id: "1", name: "Marcus Hale", pos: "RB", team: "MIA" };
const deck: WrappedDeck = {
  kind: "sim",
  partial: false,
  season_label: "Sim Season 1 · 2026",
  team_name: "Lake City Comets",
  cards: [
    { id: "bust", eyebrow: "BIGGEST BUST", title: "The one that got away", sub: "Round 2, pick 17", pro: false, locked: false, data: { player: P, projected: 168, actual: 115.6, over_proj: -52.4, why: "Missed 5 games: hamstring" } },
    { id: "trades", eyebrow: "TRADES", title: "Best and worst trade", sub: null, pro: true, locked: true, data: null },
  ],
};

describe("SeasonWrapped", () => {
  it("walks the cards, shows names as J. Surname with a photo, and locks Pro cards", () => {
    const onClose = vi.fn();
    render(<SeasonWrapped deck={deck} itemId="g1" onClose={onClose} />);
    // A deck with no intro card (the Draft and Watch report) keeps the plain card list.
    expect(screen.getByRole("button", { name: "Share this card" })).toBeTruthy();
    expect(screen.getByText("M. Hale")).toBeTruthy();
    expect(screen.getByTestId("avatar")).toBeTruthy();
    expect(screen.getByText("Missed 5 games: hamstring")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(screen.getByTestId("wrapped-locked")).toBeTruthy();
    expect(screen.getByText("Unlock with Pro")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share this card" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("the plain story is on the overlay stack, so the phone's Back (and Escape) closes it", () => {
    const onClose = vi.fn();
    const view = render(<SeasonWrapped deck={deck} itemId="g1" onClose={onClose} />);
    expect(overlayStack.size()).toBe(1);
    overlayStack.back();
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(overlayStack.size()).toBe(0);
    const again = vi.fn();
    render(<SeasonWrapped deck={deck} itemId="g1" onClose={again} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(again).toHaveBeenCalledTimes(1);
  });
});

describe("SeasonWrappedLauncher", () => {
  it("is as wide as the other primary buttons when asked, and as wide as its label otherwise", () => {
    const { rerender } = render(<SeasonWrappedLauncher label="Season Wrapped" itemId="g1" load={async () => null} />);
    expect(screen.getByRole("button", { name: "Season Wrapped" }).className).not.toContain("w-full");
    rerender(<SeasonWrappedLauncher label="Season Wrapped" itemId="g1" load={async () => null} fullWidth />);
    expect(screen.getByRole("button", { name: "Season Wrapped" }).className).toContain("w-full");
  });
});
