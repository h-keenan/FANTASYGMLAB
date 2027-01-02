import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayerQuickTop, type QuickTopNumber } from "./PlayerQuickTop";
import { usageConfidenceBars, usageTrendTone } from "@/lib/playerQuickViewPresentation";
import type { UsageTrend } from "@/lib/api";

const RISING: UsageTrend = { direction: "up", trend_pct: 13, confidence_label: "high confidence", arrow: "▲", tone: "positive", detail: "Weighted last 4 games." };
const FALLING: UsageTrend = { ...RISING, direction: "down", trend_pct: -37, arrow: "▼", tone: "negative" };

const NUMBERS: QuickTopNumber[] = [
  { key: "value", value: "9,120", label: "Value · #6", spoken: "Value 9,120" },
  { key: "next", value: "vs SEA", label: "Wk 10 · soft", spoken: "Next game: vs SEA, Wk 10 · soft" },
  { key: "projected", value: "17.4", label: "Projected", spoken: "Projected: 17.4" },
];

function top(overrides: Partial<Parameters<typeof PlayerQuickTop>[0]> = {}) {
  return render(
    <PlayerQuickTop
      playerId="p1"
      name="Cole Hart"
      nameId="pqv-name"
      contextLabel="Players"
      position="WR"
      team="DET"
      ageText="24"
      tier="elite"
      overallRating={94}
      numbers={NUMBERS}
      advice="A locked-in WR1 on a passing offense; start him every week."
      snap="full"
      {...overrides}
    />,
  );
}

describe("usage trend tone (moved here with the old hero)", () => {
  it("is positive for rising usage, amber for a confirmed decline and neutral for a mild one, never red", () => {
    expect(usageTrendTone(RISING)).toBe("positive");
    expect(usageTrendTone(FALLING)).toBe("warning");
    expect(usageTrendTone({ ...FALLING, confidence_label: "moderate confidence", trend_pct: -24 })).toBe("warning");
    expect(usageTrendTone({ ...FALLING, confidence_label: "moderate confidence", trend_pct: -8 })).toBe("neutral");
  });
  it("maps confidence to signal bars", () => {
    expect(usageConfidenceBars("high confidence")).toBe(3);
    expect(usageConfidenceBars("moderate confidence")).toBe(2);
    expect(usageConfidenceBars("")).toBe(1);
  });
});

describe("PlayerQuickTop", () => {
  it("reads name, position, helmet, team and age, with the ring, the three numbers, the sentence and the actions in that order", () => {
    top({ children: <button type="button">Add to trade</button> });
    expect(screen.getByRole("heading", { level: 2, name: "Cole Hart" })).toHaveAttribute("id", "pqv-name");
    const meta = screen.getByTestId("pqv-meta-line");
    expect(meta).toHaveTextContent("WR");
    expect(meta).toHaveTextContent("DET");
    expect(meta).toHaveTextContent("24");
    expect(meta.querySelector('[data-testid="team-helmet"]')).not.toBeNull();
    expect(screen.getByRole("img", { name: "94 overall rating" })).toBeInTheDocument();
    const numbers = screen.getByTestId("pqv-numbers");
    expect(numbers).toHaveTextContent("9,120");
    expect(numbers).toHaveTextContent("vs SEA");
    expect(numbers).toHaveTextContent("17.4");
    const order = [screen.getByRole("heading", { level: 2 }), numbers, screen.getByTestId("pqv-advice"), screen.getByRole("button", { name: "Add to trade" })];
    for (let i = 0; i < order.length - 1; i++) expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the full name, never a short form, and no NFL logo", () => {
    top({ name: "Christopher Ellison-Boone" });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Christopher Ellison-Boone");
    expect(document.querySelector("img")).toBeNull();
  });

  it("tapping the rating ring explains it", () => {
    top();
    expect(screen.getByTestId("pqv-ovr-why")).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("makes the sentence one faded line at half height and whole when pulled up", () => {
    const { unmount } = top({ snap: "peek" });
    expect(screen.getByTestId("pqv-advice")).toHaveAttribute("data-lines", "1");
    expect(screen.getByTestId("pqv-advice")).toHaveAttribute("data-fade", "true");
    unmount();
    top({ snap: "full" });
    expect(screen.getByTestId("pqv-advice")).toHaveAttribute("data-lines", "all");
    expect(screen.getByTestId("pqv-advice")).not.toHaveAttribute("data-fade");
  });

  it("draws no sentence when there is none, and a skeleton line while it loads", () => {
    const { unmount } = top({ advice: null });
    expect(screen.queryByTestId("pqv-advice")).toBeNull();
    unmount();
    const { container } = top({ advice: null, adviceLoading: true });
    expect(container.querySelector(".pqv-advice-skeleton")).not.toBeNull();
  });

  it("keeps every tile in place with a dash when the answer has no data (no projection, free agent, bye)", () => {
    top({
      numbers: [
        { key: "value", value: "—", label: "Value", spoken: "Value, none yet" },
        { key: "next", value: "—", label: "Next game", spoken: "Next game: none yet" },
        { key: "projected", value: "—", label: "Projected", spoken: "Projected: none yet" },
      ],
      team: null,
      overallRating: null,
      numbersLoading: true,
    });
    const numbers = screen.getByTestId("pqv-numbers");
    expect(within(numbers).getAllByText("—")).toHaveLength(3);
    expect(numbers).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("pqv-meta-line")).toHaveTextContent("FA");
    expect(screen.getByRole("img", { name: "Player score, none yet" })).toBeInTheDocument();
  });

  it("draws the numbers as one joined panel, every figure with the same class, each caption in its parts with a hidden dot", () => {
    top();
    const panel = screen.getByTestId("pqv-numbers");
    expect(panel).toHaveClass("nested-tile");
    const values = panel.querySelectorAll(".pqv-number-value");
    expect(values).toHaveLength(3);
    expect([...values].map((v) => v.textContent)).toEqual(["9,120", "vs SEA", "17.4"]);
    const next = panel.querySelectorAll(".pqv-number")[1];
    expect(next.querySelectorAll(".pqv-number-part")).toHaveLength(2);
    expect(next.querySelector(".pqv-number-sep")).toHaveAttribute("aria-hidden", "true");
    expect(panel.querySelectorAll(".pqv-number")[2].querySelector(".pqv-number-sep")).toBeNull();
  });

  it("puts the bye in neither the meta line nor as a pill, and separates the meta parts with hidden dots", () => {
    top();
    const meta = screen.getByTestId("pqv-meta-line");
    expect(meta).not.toHaveTextContent(/Bye/);
    expect(meta.querySelectorAll(".pqv-meta-dot")).toHaveLength(2);
    expect(meta.querySelector(".pqv-meta-dot")).toHaveAttribute("aria-hidden", "true");
  });

  it("names each number for a screen reader", () => {
    top();
    expect(screen.getByRole("group", { name: "Next game: vs SEA, Wk 10 · soft" })).toBeInTheDocument();
  });

  it("takes the Sim's own ring and no rating ring, and the prospect's logo instead of a helmet", () => {
    top({ ring: <span data-testid="hero-grade">A-</span>, overallRating: null, teamLogo: "https://example.com/logo.png", team: "Lakeside State" });
    expect(screen.getByTestId("hero-grade")).toHaveTextContent("A-");
    expect(screen.queryByTestId("pqv-ovr-why")).toBeNull();
    expect(screen.getByTestId("pqv-team-logo")).toBeInTheDocument();
    expect(screen.queryByTestId("team-helmet")).toBeNull();
  });

  it("draws no ring at all when the Sim has no grade (ring null)", () => {
    top({ ring: null, overallRating: null });
    expect(screen.queryByRole("img", { name: /rating|Player score/ })).toBeNull();
  });

  it("leaves the age off a retired or unknown player instead of printing one", () => {
    top({ ageText: null });
    expect(screen.getByTestId("pqv-meta-line")).not.toHaveTextContent("24");
  });
});
