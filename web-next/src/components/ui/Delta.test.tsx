import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { CategoryTile, StatusDot } from "@/components/ui/Tile";
import { TierGems } from "@/components/ui/TierGems";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { Delta } from "@/components/ui/Delta";

describe("Delta", () => {
  it("is a green up arrow with a signed number", () => {
    render(<Delta value={14} label="value" />);
    const el = screen.getByTestId("delta");
    expect(el).toHaveAttribute("data-delta", "up");
    expect(el).toHaveTextContent("▲+14 value");
    expect(el.getAttribute("style")).toContain("--color-delta-up");
  });
  it("is an amber down arrow, never red", () => {
    render(<Delta value={-64} />);
    const el = screen.getByTestId("delta");
    expect(el).toHaveAttribute("data-delta", "down");
    expect(el).toHaveTextContent("▼−64");
    expect(el.getAttribute("style")).toContain("--color-delta-down");
    expect(el.getAttribute("style")).not.toMatch(/danger|red/);
  });
  it("is a slate dash when flat and can hide itself", () => {
    const { rerender } = render(<Delta value={0} />);
    expect(screen.getByTestId("delta")).toHaveAttribute("data-delta", "flat");
    rerender(<Delta value={0} hideFlat />);
    expect(screen.queryByTestId("delta")).toBeNull();
  });
  it("renders nothing for missing or non-finite data (never fabricated)", () => {
    const { container, rerender } = render(<Delta value={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Delta value={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Delta value={Number.NaN} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("colour with meaning components", () => {
  it("rings an avatar in its POSITION colour, not its tier colour", () => {
    const { container } = render(<PlayerAvatar playerId="4046" tier="generational" position="WR" name="Ja'Marr Chase" />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.style.border).toContain("--color-position-wr");
    expect(img.style.border).not.toContain("--color-tier");
  });
  it("falls back to the tier colour only when the position is unknown", () => {
    const { container } = render(<PlayerAvatar playerId="4046" tier="star" />);
    expect((container.querySelector("img") as HTMLImageElement).style.border).toContain("--color-tier-elite");
  });
  it("keeps the 3px position accent bar only on the small trade card (module 3: player rows have no side bar)", () => {
    render(<CompactPlayerCard player={{ id: "1", name: "Pat Handcuffer", position: "RB" }} nonInteractive="test" compact />);
    const card = screen.getByTestId("compact-player-card");
    expect(card.className).toContain("pos-accent");
    expect(card.getAttribute("style")).toContain("--color-position-rb");
  });
  it("draws the position as the first word of the row's meta line in its colour, with no side bar and no pill", () => {
    render(<CompactPlayerCard player={{ id: "1", name: "Pat Handcuffer", position: "RB" }} nonInteractive="test" />);
    const card = screen.getByTestId("compact-player-card");
    expect(card.className).not.toContain("pos-accent");
    expect(card.querySelector(".position-badge")).toBeNull();
    expect(card.querySelector("[data-meta='pos']")?.getAttribute("style")).toContain("--color-position-rb");
  });
  it("tints the tile icon by category; the header dot is screen-reader only (status lives on the chip)", () => {
    render(
      <>
        <CategoryTile category="waivers" />
        <StatusDot state="act" category="waivers" />
      </>,
    );
    expect(screen.getByTestId("tile-category-icon").getAttribute("style")).toContain("--color-cat-waivers");
    const dot = screen.getByTestId("overview-state");
    expect(dot).toHaveAttribute("data-state", "act");
    expect(dot.className).toContain("sr-only");
  });
  it("prints gem pips that fall with the tier", () => {
    const { rerender } = render(<TierGems tier="generational" />);
    expect(screen.getByTestId("tier-gems")).toHaveAttribute("data-gems", "4");
    rerender(<TierGems tier="starter" />);
    expect(screen.getByTestId("tier-gems")).toHaveAttribute("data-gems", "2");
    rerender(<TierGems tier="depth" />);
    expect(screen.getByTestId("tier-gems")).toHaveAttribute("data-gems", "1");
  });
});
