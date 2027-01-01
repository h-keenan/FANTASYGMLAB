import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TeamRanking } from "@/lib/api";

import { RankingsHero, TopAndYouList } from "./RankingsGlass";

function team(i: number): TeamRanking {
  return {
    roster_id: String(i), team_name: `Team ${i}`, owner_name: `owner${i}`, avatar_url: null, record_label: `${12 - i}-${i}`, points_for_label: "1,000.0",
    standing_rank: i, power_rank: i, power_rank_tied: false, power_score: 5000 - i,
    franchise_rank: 3, franchise_rank_tied: false, draft_capital_rank: 1, draft_capital_rank_tied: false,
    starter_rank: 11, starter_rank_tied: false, bench_rank: 4, bench_rank_tied: false,
  } as TeamRanking;
}
const teams = Array.from({ length: 12 }, (_, i) => team(i + 1));

describe("RankingsGlass", () => {
  it("renders the hero with one line per rank (standings, roster power) and four rank bars", () => {
    render(<RankingsHero teams={teams} myRosterId="9" playoffTeams={6} weekLabel="Through week 14" standingsAvailable />);
    expect(screen.getByRole("heading", { name: "Roster Power #9 of 12" })).toBeInTheDocument();
    // The numbered bubbles are gone: each rank is one line with its position and a thin bar.
    expect(screen.getByTestId("rank-bar-seats-standings")).toHaveTextContent("Standings · through week 14#9 of 12");
    expect(screen.getByTestId("rank-bar-seats-power")).toHaveTextContent("Roster Power · roster strength#9 of 12");
    expect(screen.queryByLabelText(/seats$/)).toBeNull();
    expect(screen.getByText("Playoff line after #6")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(6);
  });

  it("lists the top three and you, then expands the rest in place", () => {
    const onOpen = vi.fn();
    render(<TopAndYouList teams={teams} view="standings" myRosterId="9" onOpenManager={onOpen} />);
    expect(screen.getByTestId("rankings-row-1")).toBeInTheDocument();
    expect(screen.getByTestId("rankings-row-9")).toBeInTheDocument();
    expect(screen.queryByTestId("rankings-row-5")).toBeNull();
    expect(screen.getByText("9 more")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /See all 12 teams/ }));
    expect(screen.getByTestId("rankings-row-5")).toBeInTheDocument();
    expect(screen.getAllByTestId("rankings-row-9")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByTestId("rankings-row-2"));
    expect(onOpen).toHaveBeenCalledWith("2", "Team 2", "owner2", null);
  });
});

describe("RankingsGlass without a team sheet (imported league)", () => {
  it("draws plain rows, not buttons that open nothing", () => {
    render(<TopAndYouList teams={teams} view="standings" myRosterId="9" />);
    expect(screen.getByTestId("rankings-row-1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open manager profile/ })).toBeNull();
    expect(screen.getByTestId("rankings-row-1").tagName).toBe("DIV");
  });
});
