import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const track = vi.hoisted(() => ({ viewed: vi.fn(), tapped: vi.fn() }));
vi.mock("@/lib/beginnerAnalytics", () => ({ trackWeeklyViewed: track.viewed, trackWeeklyItemTapped: track.tapped, trackTermHelpOpened: vi.fn() }));
vi.mock("@/components/TodayOverview", () => ({ swapHref: () => "/matchup/L1?plan=swap" }));
vi.mock("@/components/ui/PlayerAvatarSlot", () => ({ PlayerAvatarSlot: () => <span data-testid="avatar" /> }));
let level: string | null = "beginner";
vi.mock("@/context/ExperienceLevelContext", () => ({
  useExperienceLevel: () => ({ level }),
}));

import { BeginnerWeeklyCard } from "./BeginnerWeeklyCard";
import type { BeginnerWeeklyItem } from "@/lib/beginnerWeekly";

const items: BeginnerWeeklyItem[] = [
  { key: "waivers", title: "Check J. Smith on waivers", why: "Fills a need.", target: "waivers", playerId: "77", swap: null, player: { id: "77", name: "Jordan Smith", position: "RB", team: "DAL", tier: null } },
  { key: "matchup", title: "See your matchup", why: "Week 7: you play Team Rocket. See how the two lineups compare.", target: "matchup", playerId: null, swap: null, player: null },
];

describe("BeginnerWeeklyCard", () => {
  beforeEach(() => {
    track.viewed.mockClear();
    track.tapped.mockClear();
    window.localStorage.clear();
  });

  it.each(["new_to_fantasy", "beginner"])("shows for %s, collapsed with a summary, and reports one view", (l) => {
    level = l;
    render(<BeginnerWeeklyCard items={items} leagueId="L1" leagueName="My League" />);
    expect(screen.getByTestId("beginner-weekly")).toBeInTheDocument();
    expect(screen.getByText("Your things this week")).toBeInTheDocument();
    expect(track.viewed).toHaveBeenCalledWith(["waivers", "matchup"]);
  });

  it.each(["advanced", null])("is hidden for %s and sends nothing", (l) => {
    level = l;
    const { container } = render(<BeginnerWeeklyCard items={items} leagueId="L1" leagueName="My League" />);
    expect(container).toBeEmptyDOMElement();
    expect(track.viewed).not.toHaveBeenCalled();
  });

  it("renders nothing when there are no items", () => {
    level = "beginner";
    const { container } = render(<BeginnerWeeklyCard items={[]} leagueId="L1" leagueName="My League" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("expands to rows with a destination and sends item_tapped", () => {
    level = "beginner";
    render(<BeginnerWeeklyCard items={items} leagueId="L1" leagueName="My League" />);
    fireEvent.click(screen.getByRole("button", { name: /Your things this week/ }));
    const link = screen.getByTestId("beginner-weekly-waivers");
    expect(link.getAttribute("href")).toBe("/waivers/L1?name=My+League&playerId=77");
    fireEvent.click(link);
    expect(track.tapped).toHaveBeenCalledWith("waivers");
    expect(screen.getByTestId("beginner-weekly-matchup").getAttribute("href")).toBe("/matchup/L1?name=My+League");
  });
});
