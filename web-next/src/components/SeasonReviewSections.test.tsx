import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SeasonReviewSections } from "./SeasonReviewSections";
import { buildSimReviewSections } from "@/lib/simReview";

const player = { id: "g1", name: "Jalen Coker", pos: "WR", team: "CAR", headshot_id: null };

describe("SeasonReviewSections", () => {
  it("renders colored delta cards, glyph chips, path, journey and leaders from the typed list", () => {
    const sections = buildSimReviewSections({
      decisions: [{ kind: "lineup", title: "Week 2: 49.9 points sat on your bench", detail: "d", players: [{ ...player, role: "bench" }], impact: { season_value: -0.8 } }],
      review: {
        awards: [{ key: "best_trade", kind: "trade", tone: "good", label: "Best trade", headline: "Week 3 trade", players: [{ ...player, role: "get" }], delta: { value: 12.5, unit: "pts" }, outcome: "Won the deal" }],
        rank_journey: [{ week: 1, rank: 6, wins: 0, losses: 1 }, { week: 2, rank: 3, wins: 1, losses: 1 }],
        team_count: 12,
        champion_path: { name: "Champs", seed: 1, total_rounds: 2, rounds: [{ round: 2, opponent: "Foe", pts: 100, opp_pts: 90, won: true }] },
        leaders: { league: [{ pos: "WR", rows: [{ player, pts: 200, ppg: 14, team_name: "T" }] }] },
      },
    });
    render(<SeasonReviewSections sections={sections} />);
    expect(screen.getAllByTestId("review-card")).toHaveLength(2);
    const delta = screen.getAllByText("+12.5 pts").find((el) => el.getAttribute("style")?.includes("var(--color-success)"))!; // the section summary repeats the text un-styled
    expect(delta.getAttribute("style")).toContain("var(--color-success)");
    expect(screen.getAllByText("-49.9 pts").some((el) => el.getAttribute("style")?.includes("var(--color-warning)"))).toBe(true);
    expect(screen.getByTestId("review-path")).toBeTruthy();
    expect(screen.getByTestId("review-journey")).toBeTruthy();
    expect(screen.getByTestId("review-leaders")).toBeTruthy();
    expect(screen.getByText("Won the deal")).toBeTruthy();
  });

  it("names a stats section once, however many cards its rows fill", () => {
    const components = ["Lineups", "Waivers", "Trades", "Draft", "Luck"].map((label) => ({ label, score: 70, weight: 0.2 }));
    render(<SeasonReviewSections sections={buildSimReviewSections({ components })} />);
    const cards = screen.getAllByTestId("review-stat");
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card.textContent).not.toMatch(/How your grade was built/);
    expect(screen.queryByText(/\(2\)/)).toBeNull();
  });

  it("renders the weekly award tally with counts and a crest for team awards", () => {
    const sections = buildSimReviewSections({
      review: {
        award_tally: {
          weeks_counted: 14, weeks_total: 14,
          awards: [
            { key: "player_of_week", total: 4, holders: [{ id: "g1", team_id: "a", team_name: "Ghosts", player, count: 4, weeks: [1, 3, 5, 9], is_you: false }] },
            { key: "best_manager", total: 5, holders: [{ id: "b", team_id: "b", team_name: "Blitz Brothers", player: null, count: 5, weeks: [2, 4, 6, 8, 10], is_you: true }] },
          ],
        },
      },
    });
    render(<SeasonReviewSections sections={sections} />);
    expect(screen.getAllByTestId("review-tally-group")).toHaveLength(2);
    expect(screen.getByText("J. Coker")).toBeTruthy();
    expect(screen.getByText("Blitz Brothers (you)")).toBeTruthy();
    expect(screen.getByText("Weeks 1, 3, 5, 9")).toBeTruthy();
  });

  it("renders nothing for an empty list", () => {
    const { container } = render(<SeasonReviewSections sections={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
