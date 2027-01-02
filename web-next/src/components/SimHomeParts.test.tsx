import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SimFeedPreview, SimThisWeekCard } from "./SimHomeParts";
import type { SimThisWeekModel } from "@/lib/simHomeView";
import type { SimFeedItem } from "@/lib/simHomeView";
import type { SimGamePlayer } from "@/lib/simGame";

const NAMES = { "3": "End Zone Elite", "7": "Rival Rovers" };
const burrow = { role: "add" as const, id: "9", name: "Joe Burrow", pos: "QB" as const, team: "CIN" };

const items: SimFeedItem[] = [
  { id: "u", kind: "upset", label: "Upset", tone: "warning", week: 3, teamIds: ["7", "3"], lead: "Upset:", text: "Rival Rovers beat the #1 team", players: [], score: { winnerId: "7", loserId: "3", winnerPts: 121.2, loserPts: 118.9, winnerRank: 6, loserRank: 1 } },
  { id: "t", kind: "trade", label: "Trade", tone: "success", week: 3, teamIds: ["3"], lead: "End Zone Elite", text: "sends X to Rovers for Y", players: [{ ...burrow, role: "get" }] },
  { id: "i", kind: "injury", label: "Injury", tone: "warning", week: 4, teamIds: ["3"], lead: "Joe Burrow", text: "out 4 weeks", players: [burrow] },
  { id: "s", kind: "streak", label: "Streak", tone: "success", week: 4, teamIds: ["7"], lead: "Rival Rovers", text: "has won 5 in a row", players: [], run: ["W", "W", "W", "W", "W"] },
];

describe("Around the league preview rows are tappable", () => {
  it("every row is a real button with a spoken story and action, a chevron and the kit row (44px floor in ui.css)", () => {
    render(<SimFeedPreview items={items} names={NAMES} onOpenPlayer={vi.fn()} onOpenTeam={vi.fn()} onFull={vi.fn()} />);
    const rows = screen.getAllByTestId("sim-feed-row");
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      const button = within(row).getByRole("button");
      expect(button).toHaveClass("kit-row");
      expect(row.querySelector("svg")).not.toBeNull();
    }
    expect(screen.getByRole("button", { name: "Trade. End Zone Elite sends X to Rovers for Y. Open story" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Injury. Joe Burrow out 4 weeks. Open Joe Burrow" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Streak. Rival Rovers has won 5 in a row. Open team" })).toBeInTheDocument();
  });

  it("an injury opens the player, a streak opens the team, a trade and an upset open the story sheet", () => {
    const onOpenPlayer = vi.fn();
    const onOpenTeam = vi.fn();
    render(<SimFeedPreview items={items} names={NAMES} onOpenPlayer={onOpenPlayer} onOpenTeam={onOpenTeam} onFull={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Injury\./ }));
    expect(onOpenPlayer).toHaveBeenCalledWith(expect.objectContaining({ id: "9" }) as SimGamePlayer);
    fireEvent.click(screen.getByRole("button", { name: /^Streak\./ }));
    expect(onOpenTeam).toHaveBeenCalledWith("7");
    expect(screen.queryByTestId("sim-feed-sheet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Trade\./ }));
    const sheet = screen.getByTestId("sim-feed-sheet");
    expect(within(sheet).getByText("End Zone Elite sends X to Rovers for Y")).toBeInTheDocument();
    expect(within(sheet).getByText("Joe Burrow")).toBeInTheDocument();
  });

  it("the upset story shows both teams with the score and the card header goes to the full feed", () => {
    const onFull = vi.fn();
    render(<SimFeedPreview items={items} names={NAMES} onOpenPlayer={vi.fn()} onFull={onFull} />);
    fireEvent.click(screen.getByRole("button", { name: /^Upset\./ }));
    const sheet = screen.getByTestId("sim-feed-sheet");
    expect(within(sheet).getByText("Rival Rovers")).toBeInTheDocument();
    expect(within(sheet).getByText("End Zone Elite")).toBeInTheDocument();
    expect(within(sheet).getByText("121.2")).toBeInTheDocument();
    expect(within(sheet).getByText("#6 in the standings beat #1.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sim-home-feed-full"));
    expect(onFull).toHaveBeenCalledTimes(1);
  });
});

describe("This week card win bar", () => {
  const model = (winProb: number | null): SimThisWeekModel => ({
    week: 4, playoff: false, bye: false, opponentId: "7", opponentName: "Rival Rovers", youProj: 101.2, oppProj: 99.1,
    winProb, winLabel: winProb == null ? null : `${Math.round(winProb * 100)}% win`, faces: [], tag: null, youLine: "proj 101.2", oppLine: "proj 99.1", facesLabel: "Your top 0 projected starters",
    youScore: 101.2, oppScore: 99.1, scoreBasis: "projected", youRecord: "3-1", oppRecord: "2-2",
  });
  const card = (m: SimThisWeekModel) => render(<SimThisWeekCard model={m} youName="You" onOpenPlayer={vi.fn()} onSetLineup={vi.fn()} onMatchup={vi.fn()} />);

  it("draws no bar and no percentage when the server sent no win probability", () => {
    const { container } = card(model(null));
    expect(screen.queryByRole("img", { name: /win chance/i })).toBeNull();
    expect(container.textContent).not.toMatch(/\d+% (to )?win/);
    expect(container.textContent).not.toMatch(/50%/);
  });

  it("draws the bar and the percentage when there is one", () => {
    const { container } = card(model(0.64));
    expect(container.textContent).toMatch(/64% to win/);
    expect(screen.getByRole("img", { name: "Win chance 64%" })).toBeInTheDocument();
    // Both scores big with their labels and records under the names.
    expect(container.textContent).toMatch(/101\.2/);
    expect(container.textContent).toMatch(/Projected/);
    expect(container.textContent).toMatch(/3-1/);
  });
});
