import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SimAchievementsModule, SimBadgeChips, SimTrophyRow } from "./SimAchievements";
import type { SimAchievement } from "@/lib/simAchievements";

const ach = (over: Partial<SimAchievement> = {}): SimAchievement => ({
  id: "x:1", key: "x", scope: "season", rarity: "common", tone: "good", icon: "check", name: "X", detail: "Detail text", unlocked: true,
  season_no: 3, year: 2028, season_label: "S3 2028", week: 14, at: 314, progress: null, tier: null, player: null, ...over,
});

describe("SimAchievementsModule", () => {
  const payload = {
    items: [
      ach({ id: "perfect:3", name: "Perfect Season", rarity: "epic", detail: "14-0 and the title" }),
      ach({ id: "winless:2", name: "Winless Season", rarity: "rare", tone: "bad", season_no: 2, season_label: "S2 2027", at: 214 }),
      ach({ id: "wins50", name: "50 Career Wins", scope: "career", unlocked: false, rarity: "rare", progress: { current: 30, target: 50, text: "30 of 50 wins" }, at: null, week: null }),
    ],
  };

  it("shows unlocked badges with the shared season label and locked ones with progress", () => {
    render(<SimAchievementsModule payload={payload} seasonNo={3} openOnPhone />);
    const rows = screen.getAllByTestId("achievement-row");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("Perfect Season")).toBeTruthy();
    expect(within(rows[0]).getByText("S3 2028 · Wk 14")).toBeTruthy();
    expect(within(rows[0]).getByText("Epic")).toBeTruthy();
    expect(rows[2].getAttribute("data-unlocked")).toBe("false");
    expect(within(rows[2]).getByText("30 of 50 wins")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "50 Career Wins progress" }).getAttribute("aria-valuenow")).toBe("60");
  });

  it("opens a badge's detail on tap and closes it again", async () => {
    render(<SimAchievementsModule payload={payload} seasonNo={3} openOnPhone />);
    const row = screen.getAllByTestId("achievement-row")[0];
    expect(screen.queryByTestId("achievement-detail")).toBeNull();
    fireEvent.click(row);
    expect(screen.getByTestId("achievement-detail").textContent).toContain("14-0 and the title");
    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByTestId("achievement-detail")).toBeNull());
  });

  it("renders nothing for an older server and an empty hint for a fresh game", () => {
    const { container } = render(<SimAchievementsModule payload={undefined} />);
    expect(container.firstChild).toBeNull();
    render(<SimAchievementsModule payload={{ items: [] }} openOnPhone id="empty" />);
    expect(screen.getByText(/Nothing earned yet/)).toBeTruthy();
  });
});

describe("team and player rows", () => {
  it("renders trophies only when there are titles", () => {
    const { container } = render(<SimTrophyRow rows={[]} />);
    expect(container.firstChild).toBeNull();
    render(<SimTrophyRow rows={[{ label: "S3 2028", record: "12-2" }]} />);
    expect(screen.getByTestId("sim-trophy-row").textContent).toContain("S3 2028");
  });
  it("renders badge chips with the season", () => {
    render(<SimBadgeChips items={[ach({ name: "League MVP" })]} />);
    expect(screen.getByTestId("sim-badge-chips").textContent).toContain("League MVP");
    expect(screen.getByTestId("sim-badge-chips").textContent).toContain("S3 2028");
  });
});

describe("badges", () => {
  const badge = (over: Partial<SimAchievement>) => {
    const { container } = render(<SimBadgeChips items={[ach(over)]} />);
    return container.querySelector("[data-testid=achievement-badge]") as HTMLElement;
  };

  it("fills by rarity: epic gold, rare teal, common neutral, and every bad badge neutral", () => {
    expect(badge({ rarity: "epic", key: "perfect_season" }).dataset.tone).toBe("epic");
    expect(badge({ rarity: "rare", key: "champion" }).dataset.tone).toBe("rare");
    expect(badge({ rarity: "common", key: "perfect_lineup" }).dataset.tone).toBe("neutral");
    expect(badge({ rarity: "rare", tone: "bad", key: "winless" }).dataset.tone).toBe("neutral");
  });

  it("a locked badge keeps its symbol in a muted outline, with no dashes", () => {
    const el = badge({ rarity: "epic", key: "perfect_season", unlocked: false });
    expect(el.dataset.tone).toBe("locked");
    expect(el.style.boxShadow).toContain("inset");
    expect(el.style.border).not.toContain("dashed");
    expect(el.querySelector("[data-testid=badge-symbol]")).not.toBeNull();
  });

  it("draws W or L and the number for a streak and 2x for back-to-back", () => {
    expect(badge({ key: "win_streak", detail: "8 wins in a row (through week 9)." }).textContent).toBe("W8");
    expect(badge({ key: "back_to_back" }).textContent).toBe("2×");
  });

  it("an unknown key from a newer server draws the trophy fallback and does not crash", () => {
    const el = badge({ key: "some_future_badge", icon: "sparkle" });
    expect(el.querySelector("[data-testid=badge-symbol] path")).not.toBeNull();
  });

  it("keeps the rarity word in the row, so colour is never the only signal", () => {
    render(<SimAchievementsModule payload={{ items: [ach({ id: "a:1", key: "perfect_season", rarity: "epic", name: "Perfect Season" })] }} seasonNo={3} openOnPhone />);
    expect(within(screen.getAllByTestId("achievement-row")[0]).getByText("Epic")).toBeTruthy();
  });
});
