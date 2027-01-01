import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import Page from "./page";
import { GUIDE_STEPS } from "@/lib/firstLeagueGuide";
import { GUIDE_FAQ } from "@/lib/seo/guideFaq";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));

describe("/start-your-first-league structured data", () => {
  it("emits FAQPage JSON-LD with one question per guide step", () => {
    const { container } = render(<Page />);
    const blocks = Array.from(container.querySelectorAll('script[type="application/ld+json"]')).map((el) => JSON.parse(el.textContent || "{}"));
    const faq = blocks.find((b) => b["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength(GUIDE_STEPS.length);
    expect(faq.mainEntity[0].name).toBe(GUIDE_FAQ[0].q);
  });

  it("answers only with text the guide itself defines", () => {
    const source = JSON.stringify(GUIDE_STEPS);
    for (const item of GUIDE_FAQ) {
      for (const sentence of item.a.split(/(?<=\.)\s+/)) {
        expect(source).toContain(sentence.replace(/"/g, '\\"'));
      }
    }
  });
});
