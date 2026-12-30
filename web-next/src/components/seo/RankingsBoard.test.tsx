import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { groupTiers, type BoardRow } from "@/lib/seo/rankingsBoard";
import type { PublicPlayer } from "@/lib/seo/publicValues";

import { RankingsBoard } from "./RankingsBoard";
import { RankingsMoves } from "./RankingsMoves";

const mk = (id: string, rank: number, score: number, tier: string, extra: Partial<PublicPlayer> = {}): BoardRow => ({
  rank,
  slug: `player-${id}`,
  other: { rank: 2, value: 9310 },
  weekDelta: 3,
  player: { player_id: id, name: `Player ${id}`, position: "WR", team: "SEA", age: 24, score, tier, position_rank: rank, overall_rank: rank, trend: "Stable", age_phase: "prime", prime_window: [24, 29], ...extra } as PublicPlayer,
});

describe("RankingsBoard", () => {
  it("renders a glass card per tier with crawlable player links, and lazy-loads nothing per row", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { container } = render(<RankingsBoard tiers={groupTiers([mk("1", 1, 9000, "Elite"), mk("2", 2, 7000, "Starter")])} otherLabel="Superflex" positionUpper="WR" />);
    expect(screen.getAllByTestId("rankings-tier")).toHaveLength(2);
    expect(container.querySelector('a[href="/dynasty-players/player-1"]')?.textContent).toBe("Player 1");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.querySelectorAll("img").length).toBeGreaterThan(0);
    expect(Array.from(container.querySelectorAll("img")).every((img) => img.getAttribute("loading") === "eager")).toBe(true);
  });

  it("only the first rows load their photo now; the rest wait until scrolled near", () => {
    const rows = Array.from({ length: 30 }, (_, i) => mk(String(i + 1), i + 1, 9000 - i, "Elite"));
    const { container } = render(<RankingsBoard tiers={groupTiers(rows)} otherLabel="Superflex" positionUpper="WR" />);
    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.filter((img) => img.getAttribute("loading") === "eager")).toHaveLength(12);
    expect(imgs.filter((img) => img.getAttribute("loading") === "lazy")).toHaveLength(18);
  });

  it("expands on tap, shows the other format and age curve, and fetches the sparkline only then", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ status: "ok", points: [{ date: "2026-10-01", rating: 90 }, { date: "2026-12-01", rating: 93 }] }) }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<RankingsBoard tiers={groupTiers([mk("9", 1, 9000, "Elite")])} otherLabel="Superflex" positionUpper="WR" />);
    expect(screen.queryByText("Superflex rank")).toBeNull();
    fireEvent.click(screen.getByText("Player 9"));
    expect(await screen.findByText("WR2 · 9,310")).toBeTruthy();
    expect(screen.getByText("Peak through 29")).toBeTruthy();
    expect(screen.getByTestId("row-open").getAttribute("href")).toBe("/dynasty-players/player-9");
    expect(fetchSpy).toHaveBeenCalledWith("/api/public-rating-history/9");
  });

  it("does not remember a failed history read: Try again asks once more and shows the chart", async () => {
    const good = { ok: true, json: async () => ({ status: "ok", points: [{ date: "2026-10-01", rating: 90 }, { date: "2026-12-01", rating: 93 }] }) };
    const fetchSpy = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(good);
    vi.stubGlobal("fetch", fetchSpy);
    render(<RankingsBoard tiers={groupTiers([mk("77", 1, 9000, "Elite")])} otherLabel="Superflex" positionUpper="WR" />);
    fireEvent.click(screen.getByText("Player 77"));
    expect(await screen.findByText(/Couldn't load his history/)).toBeTruthy();
    expect(screen.queryByText("History is not available for him yet.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("rank-sparkline")).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("omits the age-curve line and meta phrase when there is no curve data", () => {
    render(<RankingsBoard tiers={groupTiers([mk("4", 1, 9000, "Elite", { age_phase: null, prime_window: null })])} otherLabel="Superflex" positionUpper="WR" />);
    fireEvent.click(screen.getByText("Player 4"));
    expect(screen.queryByText("Age curve")).toBeNull();
    expect(screen.getByTestId("rankings-row").textContent).not.toContain("prime");
  });
});

describe("RankingsMoves", () => {
  it("renders nothing without real moves and uses Delta (amber down, never red) otherwise", () => {
    const { container, rerender } = render(<RankingsMoves moves={[]} />);
    expect(container.textContent).toBe("");
    rerender(<RankingsMoves moves={[mk("1", 1, 9000, "Elite"), mk("2", 2, 8000, "Elite", {})].map((r, i) => ({ ...r, weekDelta: i ? -4 : 6 }))} />);
    expect(screen.getAllByTestId("delta").map((d) => d.getAttribute("data-delta"))).toEqual(["up", "down"]);
  });
});
