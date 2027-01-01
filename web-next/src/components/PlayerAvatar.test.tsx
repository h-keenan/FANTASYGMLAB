import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { optimizedHeadshotUrl, PlayerAvatar } from "./PlayerAvatar";

// The headshot <img> has alt="" (decorative — the player's name is always
// shown as real text elsewhere in the row), which removes it from the
// accessibility tree, so these query the DOM directly rather than by role.
describe("PlayerAvatar", () => {
  it("requests the headshot through the image optimizer, sized to the drawn (scaled) circle at 3x", () => {
    const { container } = render(<PlayerAvatar playerId="4046" size={36} />);
    const src = container.querySelector("img")?.getAttribute("src") ?? "";
    expect(src).toBe(`/_next/image?url=${encodeURIComponent("https://sleepercdn.com/content/nfl/players/4046.jpg")}&w=256&q=75`);
  });

  it("picks the smallest allowed width, capped at 384, and leaves other hosts alone", () => {
    const u = "https://sleepercdn.com/content/nfl/players/1.jpg";
    expect(optimizedHeadshotUrl(u, 20)).toContain("&w=64&");
    expect(optimizedHeadshotUrl(u, 28)).toContain("&w=96&");
    expect(optimizedHeadshotUrl(u, 112)).toContain("&w=384&");
    expect(optimizedHeadshotUrl(u, 400)).toContain("&w=384&");
    expect(optimizedHeadshotUrl("https://example.com/a.png", 36)).toBe("https://example.com/a.png");
  });

  it("watches a glowing avatar so an off-screen one can pause its glow", () => {
    const observed: Element[] = [];
    let callback: IntersectionObserverCallback = () => {};
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe(el: Element) {
        observed.push(el);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const { container } = render(<PlayerAvatar playerId="4046" tier="generational" size={36} />);
    const glow = container.querySelector(".prestige-glow") as HTMLElement;
    expect(observed).toContain(glow);
    callback([{ target: glow, isIntersecting: false } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(glow.hasAttribute("data-offscreen")).toBe(true);
    callback([{ target: glow, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(glow.hasAttribute("data-offscreen")).toBe(false);
    vi.unstubAllGlobals();
  });

  it("asks for a big eager hero photo at high priority only", () => {
    const hero = render(<PlayerAvatar playerId="4046" size={88} eager />).container.querySelector("img");
    expect(hero?.getAttribute("fetchpriority")).toBe("high");
    const row = render(<PlayerAvatar playerId="4046" size={36} eager />).container.querySelector("img");
    expect(row?.getAttribute("fetchpriority")).toBeNull();
  });

  it("titles the ring with the resolved tier's semantic label", () => {
    const { container } = render(<PlayerAvatar playerId="4046" tier="generational" />);

    expect(container.querySelector("img")).toHaveAttribute("title", "Generational");
  });

  it("omits the title when no caller passed a tier at all", () => {
    const { container } = render(<PlayerAvatar playerId="4046" />);

    expect(container.querySelector("img")).not.toHaveAttribute("title");
  });

  it("titles the no-photo fallback ring too", () => {
    const { container } = render(<PlayerAvatar playerId={null} tier="impact_starter" />);

    expect(container.querySelector("[data-avatar-fallback]")).toHaveAttribute("title", "Impact Starter");
  });

  // coridian_, 2026-10-18: "The prestige ring is still too small around
  // player PFP's" — a flat 2px border read fine at small list-row sizes
  // but was proportionally thin on PQV's 112px hero avatar.
  it("thickens the ring for larger hero-sized avatars without changing small list-row sizes", () => {
    const small = render(<PlayerAvatar playerId="4046" tier="starter" size={32} />);
    expect(small.container.querySelector("img")?.style.border).toContain("2px");

    const hero = render(<PlayerAvatar playerId="4046" tier="starter" size={112} />);
    expect(hero.container.querySelector("img")?.style.border).toContain("5px");
  });

  // coridian_, 2026-10-19 (queued cosmetic): only the top three tiers glow.
  it("glows the top three tiers, not starter and below", () => {
    const generational = render(<PlayerAvatar playerId="4046" tier="generational" />);
    expect(generational.container.querySelector(".prestige-glow > img")).not.toBeNull();

    const elite = render(<PlayerAvatar playerId="4046" tier="elite" />);
    expect(elite.container.querySelector(".prestige-glow > img")).not.toBeNull();

    const impactStarter = render(<PlayerAvatar playerId="4046" tier="impact_starter" />);
    expect(impactStarter.container.querySelector(".prestige-glow > img")).not.toBeNull();

    const starter = render(<PlayerAvatar playerId="4046" tier="starter" />);
    expect(starter.container.querySelector(".prestige-glow")).toBeNull();

    const noTier = render(<PlayerAvatar playerId="4046" />);
    expect(noTier.container.querySelector(".prestige-glow")).toBeNull();
  });

  // coridian_, "pqv still opens wrong" (2026-11-14): the PQV shell resizes the circle with CSS (112px full, 56px peek), and an
  // initials font computed from the `size` prop overflowed the smaller circle. The label scales with the circle's own box.
  it("sizes fallback initials from the circle's own box (container units), never from the size prop in px", () => {
    for (const size of [24, 56, 112]) {
      const { container, unmount } = render(<PlayerAvatar playerId={null} size={size} fallbackLabel="JS" />);
      const circle = container.querySelector<HTMLElement>("[data-avatar-fallback]")!;
      const label = container.querySelector<HTMLElement>("[data-avatar-initials]")!;
      expect(circle.style.containerType).toBe("inline-size");
      expect(circle.style.fontSize).toBe("");
      expect(label.getAttribute("style")).toContain("cqw");
      expect(label.textContent).toBe("JS");
      unmount();
    }
  });
});

describe("PlayerAvatar shape", () => {
  it("keeps a fixed circle that a narrow column cannot squash into an oval", () => {
    const { container } = render(<PlayerAvatar playerId="4046" size={40} />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.style.maxWidth).toBe("none");
    expect(img.style.flexShrink).toBe("0");
    expect(img.style.width).toBe(img.style.height);
  });

  // Batch F (2026-11): the fallback chain is headshot -> team logo (DEF) -> position-coloured monogram, never an empty disc.
  it("draws initials, never a whole name, when the caller passes a name as the label and there is no photo", () => {
    const { container } = render(<PlayerAvatar playerId={null} size={40} fallbackLabel="Test Q" />);
    expect(container.querySelector("[data-avatar-fallback]")?.textContent).toBe("TQ");
  });

  it("falls back to a monogram when the headshot fails to load", () => {
    const { container } = render(<PlayerAvatar playerId="4046" name="Patrick Mahomes" position="QB" />);
    fireEvent.error(container.querySelector("img")!);
    const disc = container.querySelector("[data-avatar-fallback]") as HTMLElement;
    expect(container.querySelector("img")).toBeNull();
    expect(disc.textContent).toBe("PM");
    expect(disc.style.color).toContain("--color-position-qb");
  });

  it("shows our own helmet for a defense, never an NFL logo", () => {
    const { container } = render(<PlayerAvatar playerId="SF" name="49ers D/ST" position="DEF" team="SF" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-testid=team-helmet]")?.getAttribute("data-team")).toBe("SF");
  });

  it("gives a made-up player (no id) initials, not an empty circle", () => {
    const { container } = render(<PlayerAvatar playerId={null} name="Ranked Player 0" position="WR" />);
    expect(container.querySelector("[data-avatar-fallback]")?.textContent).toBe("R0");
  });

  it("shows initials, never an <img>, for a made-up sample id", () => {
    const { container } = render(<PlayerAvatar playerId="s1" name="Alex Sampleton" position="QB" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-avatar-fallback]")?.textContent).toBe("AS");
  });

  it("keeps the photo invisible until it loads, so a failing one never flashes the broken glyph", () => {
    const { container } = render(<PlayerAvatar playerId="4046" name="Patrick Mahomes" />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.style.opacity).toBe("0");
    fireEvent.load(img);
    expect(img.style.opacity).toBe("1");
  });
});
