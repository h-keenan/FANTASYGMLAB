import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PublicBoard, PublicPlayer, PublicRatingHistory } from "@/lib/seo/publicValues";

const fetchBoard = vi.fn();
const fetchPublicRatingHistory = vi.fn();

vi.mock("@/lib/seo/publicValues", async () => {
  const actual = await vi.importActual<typeof import("@/lib/seo/publicValues")>("@/lib/seo/publicValues");
  return { ...actual, fetchBoard: (...args: unknown[]) => fetchBoard(...args), fetchPublicRatingHistory: (...args: unknown[]) => fetchPublicRatingHistory(...args) };
});
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); }, usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));

import DynastyPlayerPage, { generateMetadata } from "./page";

function p(over: Partial<PublicPlayer> = {}): PublicPlayer {
  return {
    player_id: "7",
    name: "Ja'Marr Chase",
    position: "WR",
    team: "CIN",
    age: 26,
    years_exp: 5,
    status: "Active",
    injury_status: null,
    score: 8420,
    trade_score: 8100,
    overall_rank: 5,
    position_rank: 3,
    tier: "Elite",
    overall_rating: 87,
    trend: "Rising",
    ...over,
  };
}
function board(players: PublicPlayer[], format: "1qb" | "superflex" = "1qb"): PublicBoard {
  return { format, tep: false, scoring: "PPR", teams: 12, generated_at: "2026-12-03T00:00:00Z", source_updated_at: "2026-12-03T00:00:00Z", players };
}
const peers = Array.from({ length: 14 }, (_, i) => p({ player_id: String(100 + i), name: `Peer ${i}`, position_rank: 10 + i, overall_rank: 20 + i, age: 22 + i }));

async function renderPage(history: PublicRatingHistory | null) {
  fetchBoard.mockImplementation(async (format: string) => board([p(), ...peers], format as "1qb"));
  fetchPublicRatingHistory.mockResolvedValue(history);
  const ui = await DynastyPlayerPage({ params: Promise.resolve({ slug: "jamarr-chase" }) });
  return render(ui);
}

describe("public dynasty player page", () => {
  beforeEach(() => {
    fetchBoard.mockReset();
    fetchPublicRatingHistory.mockReset();
  });

  it("keeps the h1 keywords and meta, and leads with the hero numbers", async () => {
    await renderPage({ status: "insufficient_history", points: [{ date: "2026-12-03", rating: 87 }], first_date: "2026-12-03", current_rating: 87 });
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("Ja'Marr Chase");
    expect(h1).toHaveTextContent("Dynasty Value: WR3, #5 Overall");
    const hero = screen.getByTestId("player-hero");
    expect(within(hero).getByRole("img", { name: "87 overall rating" })).toBeInTheDocument();
    expect(within(hero).getByText("WR3")).toBeInTheDocument();
    expect(hero).toHaveTextContent("#5 overall");
    // value, trade gap and workload live in the stat strip under the hero
    const strip = screen.getByTestId("player-stat-tiles");
    expect(strip).toHaveTextContent("8,420");
    expect(strip).toHaveTextContent("Value");
    expect(within(strip).getByTestId("player-tile-delta")).toHaveAttribute("data-delta", "down");
    expect(strip).toHaveTextContent("Rising");

    fetchBoard.mockImplementation(async (format: string) => board([p(), ...peers], format as "1qb"));
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "jamarr-chase" }) });
    expect(meta.title).toBe("Ja'Marr Chase Dynasty Value: WR3, #5 Overall");
    expect(meta.alternates?.canonical).toContain("/dynasty-players/jamarr-chase");
  });

  it("states honestly that history starts later when fewer than two days are stored", async () => {
    await renderPage({ status: "insufficient_history", points: [{ date: "2026-12-03", rating: 87 }], first_date: "2026-12-03", current_rating: 87 });
    expect(screen.getByTestId("player-trend-note")).toHaveTextContent("History starts Dec 3");
    expect(screen.queryByTestId("player-trend-chart")).not.toBeInTheDocument();
    expect(screen.queryByTestId("player-trend-delta")).not.toBeInTheDocument();
  });

  it("draws the stored trend with its real delta and ranges when history exists", async () => {
    const points = Array.from({ length: 21 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 12) + i * 86_400_000).toISOString().slice(0, 10), rating: 80 + Math.floor(i / 5) }));
    await renderPage({ status: "ok", points, first_date: points[0].date, current_rating: 84 });
    expect(screen.getByTestId("player-trend-delta")).toHaveTextContent("+4 over 20 days");
    expect(screen.getByRole("tab", { name: "30D" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "1Y" })).toBeInTheDocument();
  });

  it("says history is unavailable instead of inventing a trend when the service fails", async () => {
    await renderPage(null);
    expect(screen.getByTestId("player-trend-note")).toHaveTextContent(/not available/i);
  });

  it("has one slim connect line high on the page, naming the player, before the bottom block", async () => {
    await renderPage(null);
    const nudge = screen.getByTestId("seo-connect-nudge");
    expect(nudge).toHaveTextContent("See what Ja'Marr Chase is worth in your league");
    const link = within(nudge).getByRole("link", { name: "Connect free" });
    expect(link.getAttribute("href")).toContain("utm_campaign=player_page");
    expect(link.getAttribute("href")).toMatch(/#get-started$/);
    const region = screen.getByRole("region", { name: "Open FantasyDesk" });
    expect(nudge.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the CTAs with their UTM tags and the scouting text in the HTML", async () => {
    await renderPage(null);
    const cta = screen.getByRole("region", { name: "Open FantasyDesk" });
    const hrefs = within(cta).getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.length).toBeGreaterThanOrEqual(3);
    for (const href of hrefs) {
      expect(href).toContain("utm_campaign=player_page");
      expect(href).toContain("utm_content=jamarr-chase");
    }
    // scouting row opens by default so the model facts are crawlable text
    expect(screen.getByText(/workload trend signal for him currently reads rising/)).toBeInTheDocument();
    expect(screen.getByTestId("player-section-nearby")).toBeInTheDocument();
    expect(document.querySelectorAll('script[type="application/ld+json"]').length).toBeGreaterThanOrEqual(2);
  });

  it("is a 404 for a player outside the page set", async () => {
    fetchBoard.mockImplementation(async (format: string) => board([p(), ...peers], format as "1qb"));
    await expect(DynastyPlayerPage({ params: Promise.resolve({ slug: "nobody" }) })).rejects.toThrow("notFound");
  });
});
