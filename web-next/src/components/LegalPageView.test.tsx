import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import legalContent from "@/data/legalContent.json";
import { SUPPORT_EMAIL } from "@/lib/support";
import { LegalPageView } from "./LegalPageView";

const privacy = (legalContent as { pages: Record<string, { sections: { title: string; paragraphs: string[]; bullets: string[] }[] }> }).pages.privacy;

describe("LegalPageView", () => {
  it("renders one plain row per section (no icon tile) and opens the first", () => {
    render(<LegalPageView pageKey="privacy" />);
    const first = privacy.sections[0];
    expect(screen.getByText(first.paragraphs[0])).toBeInTheDocument();
    expect(screen.queryAllByTestId("expand-tile")).toHaveLength(0);
    expect(screen.getByTestId("legal-sections").children).toHaveLength(privacy.sections.length);
  });

  it("expands a closed section to its verbatim text and bolds bullet lead-ins", () => {
    render(<LegalPageView pageKey="privacy" />);
    const idx = privacy.sections.findIndex((s) => s.bullets.length > 0);
    const section = privacy.sections[idx];
    const toggle = screen.getAllByRole("button", { name: new RegExp(section.title) })[0];
    if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
    expect(screen.getByText(section.paragraphs[0])).toBeInTheDocument();
    expect(document.querySelectorAll("li strong").length).toBeGreaterThan(0);
  });

  it("has a primary mailto button and no text arrows", () => {
    const { container } = render(<LegalPageView pageKey="refund" />);
    expect(screen.getByTestId("legal-contact")).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
    expect(container.textContent).not.toMatch(/[\u2190\u2192]/);
    expect(container.querySelector('[data-icon="arrow-left"]')).not.toBeNull();
  });
});
