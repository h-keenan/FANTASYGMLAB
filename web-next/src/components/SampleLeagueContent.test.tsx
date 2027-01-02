import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SampleLeagueContent } from "./SampleLeagueContent";

describe("SampleLeagueContent", () => {
  // Tab bodies cross-fade (PresenceSwap); under reduced motion they swap instantly, which keeps these assertions synchronous.
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {} }),
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-expect-error test cleanup
    delete window.matchMedia;
  });

  it("labels the page as a sample and links the CTA to the real connect flow", () => {
    render(<SampleLeagueContent />);
    const banner = screen.getByTestId("sample-banner");
    expect(banner.textContent).toContain("Sample league");
    expect(screen.getAllByRole("link", { name: "Connect your league" })[0].getAttribute("href")).toBe("/connect-league");
  });

  it("opens on the sample Dashboard with the real modules, filled from static data and no network", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<SampleLeagueContent />);
    expect(screen.getByTestId("sample-dashboard")).toBeTruthy();
    // Today: the six-row This week overview (lineup, waivers, trades, news, next week, playoffs) and the top priority.
    expect(screen.getByRole("heading", { name: "This week" })).toBeTruthy();
    expect(screen.getByTestId("overview-rows").children).toHaveLength(6);
    // The sample Today is fully populated (matchup hero, a waiver add with its drop, a trade with its partner), not "unavailable" tiles.
    expect(screen.getByTestId("today-matchup")).toHaveTextContent("Example Eagles");
    expect(screen.getByTestId("overview-waivers")).toHaveTextContent("Pat Handcuffer");
    expect(screen.getByTestId("overview-trades")).toHaveTextContent("Team Placeholder");
    // Standing and playoff odds live in the Playoffs row (its My Team shortcut is inert in the sample).
    expect(screen.getByTestId("overview-playoffs")).toBeTruthy();
    // League activity moved to the League tab: the sample Today no longer carries it.
    expect(screen.queryByTestId("league-pulse-card")).toBeNull();
    expect(screen.getByTestId("sample-banner")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks Dashboard links in the sample and explains why", () => {
    render(<SampleLeagueContent />);
    expect(screen.queryByTestId("sample-blocked")).toBeNull();
    fireEvent.click(screen.getByTestId("overview-see-all"));
    expect(screen.getByTestId("sample-blocked").textContent).toContain("Connect your league");
  });

  it("browses roster, game plan and trade with the banner persistent and no network", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<SampleLeagueContent />);
    fireEvent.click(screen.getByRole("tab", { name: "Roster" }));
    expect(screen.getByText("Alex Sampleton")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Top moves" }));
    expect(screen.getByText(/Sell Casey Placeholder/)).toBeTruthy();
    expect(screen.getByTestId("sample-banner")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open sample trade/ }));
    expect(screen.getByTestId("sample-verdict").textContent).toBe("Fair");
    expect(screen.getByTestId("sample-banner")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("wears the shared chrome: sticky tab strip, in-flow bottom stack and an inert (no arrows) dashboard", () => {
    render(<SampleLeagueContent />);
    expect(screen.getByTestId("sample-tab-strip").className).toContain("sticky");
    const stack = screen.getByTestId("sample-bottom-stack");
    expect(stack.className).toContain("bottom-stack");
    expect(stack.querySelector('[data-testid="sample-tab-bar"]')).toBeTruthy();
    // Taps are off, so the dashboard opts into the inert-links scope (hides arrows/chevrons in CSS).
    expect(screen.getByTestId("sample-dashboard").hasAttribute("data-inert-links")).toBe(true);
    // The banner is one slim row: badge + CTA, no stacked layout.
    expect(screen.getByTestId("sample-banner").className).toContain("items-center");
  });

  it("ends the Trade tab with a connect-your-league CTA module", () => {
    render(<SampleLeagueContent />);
    fireEvent.click(screen.getByRole("tab", { name: "Trade" }));
    // One in the desktop rail (lg+) and one at the end of the tab (hidden from lg).
    const cta = screen.getAllByTestId("sample-connect-module")[0];
    expect(cta.textContent).toContain("Connect your league to see yours");
    expect(cta.querySelector("a")?.getAttribute("href")).toBe("/connect-league");
  });

  it("builds Roster, Top moves and Trade from the shipped templates, every player with an avatar", () => {
    render(<SampleLeagueContent />);
    fireEvent.click(screen.getByRole("tab", { name: "Roster" }));
    expect(screen.getAllByTestId("sample-player")).toHaveLength(8);
    expect(screen.getAllByTestId("player-avatar-slot")).toHaveLength(8);
    fireEvent.click(screen.getByRole("tab", { name: "Top moves" }));
    expect(screen.getByTestId("status-header")).toBeTruthy();
    expect(screen.getAllByTestId("status-attention-accordion").length).toBe(3);
    expect(screen.getAllByTestId("player-avatar-slot").length).toBeGreaterThanOrEqual(3);
    fireEvent.click(screen.getByRole("button", { name: /Open sample trade/ }));
    expect(screen.getByTestId("sample-trade-card")).toBeTruthy();
    // 2 players you send + 1 you get, each as a compact player card with an avatar.
    expect(screen.getAllByTestId("player-avatar-slot")).toHaveLength(3);
  });

  it("has six tabs in one row: the old four are still there, plus Waivers and Matchup", () => {
    render(<SampleLeagueContent />);
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    for (const name of ["Today", "Roster", "Waivers", "Matchup", "Top moves", "Trade"]) expect(names.some((n) => n?.includes(name))).toBe(true);
    expect(screen.getAllByTestId("sample-tab-bar")).toHaveLength(1);
  });

  it("Matchup shows the real hero, best swap and lineup rows on made-up players, and taps stay inside the sample", () => {
    render(<SampleLeagueContent />);
    // Today's own first load may read the data-age line once; the new tabs must add no request of their own.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fireEvent.click(screen.getByRole("tab", { name: "Matchup" }));
    const view = screen.getByTestId("sample-matchup");
    expect(view.textContent).toContain("62% to win");
    expect(view.textContent).toContain("Example Eagles");
    expect(view.textContent).toContain("You lead by 8.7");
    expect(screen.getByTestId("matchup-swap-gain").textContent).toBe("+4.2");
    expect(screen.getByTestId("matchup-swap-start").textContent).toContain("Exampleton");
    expect(screen.getByTestId("matchup-swap-sit").textContent).toContain("Testwell");
    expect(screen.queryByTestId("sample-blocked")).toBeNull();
    fireEvent.click(screen.getByTestId("matchup-plan-swap"));
    expect(screen.getByTestId("sample-blocked").textContent).toContain("Connect your league");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Waivers shows made-up free agents with a cut each, and the review tap stays inside the sample", () => {
    render(<SampleLeagueContent />);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fireEvent.click(screen.getByRole("tab", { name: "Waivers" }));
    const view = screen.getByTestId("sample-waivers");
    expect(view.textContent).toContain("Pat Handcuffer");
    expect(view.textContent).toContain("Reese Wirewell");
    expect(view.textContent).toContain("Lee Coverwell");
    expect(view.textContent).toContain("Sam Dummings");
    expect(screen.getByTestId("top-waiver-target").textContent).toContain("$3\u2013$6");
    fireEvent.click(screen.getByRole("button", { name: "Review add" }));
    expect(screen.getByTestId("sample-blocked").textContent).toContain("Connect your league");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
