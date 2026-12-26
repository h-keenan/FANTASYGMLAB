import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BasketballContent } from "./BasketballContent";
import { api } from "@/lib/api";
import { pick, week } from "@/lib/basketballFixtures";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, basketball: { getWeek: vi.fn(), keepPick: vi.fn(), changePick: vi.fn() } } };
});

const PHONE = 390;

// Same rule as simNoHorizontalOverflow.test.ts: nothing on the My week screen may force the page wider than a phone.
describe("My week cannot widen the page at 390px", () => {
  it("has no fixed width above the viewport and keeps the player line in a shrinkable column", async () => {
    (api.basketball as unknown as { getWeek: ReturnType<typeof vi.fn> }).getWeek.mockResolvedValue(
      week([pick("p1", "Alexandros Konstantinopoulos-Wolfeschlegelsteinhausen", { availability: "questionable" })]),
    );
    const { container } = render(<BasketballContent />);
    await screen.findByTestId("basketball-card");
    for (const el of Array.from(container.querySelectorAll<HTMLElement>("[style]"))) {
      const w = parseFloat(el.style.width);
      if (!Number.isNaN(w) && el.style.width.endsWith("px")) expect(w).toBeLessThanOrEqual(PHONE);
    }
    // The shared PlayerLine shows "J. Surname" in a min-w-0 column inside a min-w-0 wrapper, so a long name wraps.
    const line = screen.getByTestId("player-line");
    expect(line.querySelector(".min-w-0")).not.toBeNull();
    expect(line.parentElement?.className).toContain("min-w-0");
  });

  it("pins the card, the pick row and the option rows to shrink instead of widen", () => {
    const css = readFileSync(join(__dirname, "basketball.css"), "utf8");
    for (const rule of [".bb-card {", ".bb-card-top {", ".bb-card-pick {", ".bb-card-main {"]) {
      const body = css.slice(css.indexOf(rule), css.indexOf("}", css.indexOf(rule)));
      expect(body, rule).toContain("min-width: 0");
    }
    expect(css.slice(css.indexOf(".bb-option {"), css.indexOf("}", css.indexOf(".bb-option {")))).toContain("width: 100%");
    const src = readFileSync(join(__dirname, "BasketballContent.tsx"), "utf8") + readFileSync(join(__dirname, "BasketballPickSheet.tsx"), "utf8");
    expect(/\bgrid-cols-\d|\b(sm|md|lg):grid-cols/.test(src)).toBe(false);
  });
});
