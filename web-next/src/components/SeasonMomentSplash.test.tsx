import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DirectionCheckinCard } from "./DirectionCheckinCard";
import { TradeDeadlineCard } from "./TradeDeadlineCard";
import { api, TEAM_STANCE_OPTIONS } from "@/lib/api";
import { STANCE_CHOICES } from "@/lib/seasonMomentsView";
import { resetDismissedForTests } from "@/lib/todayDismiss";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }), usePathname: () => "/dashboard/L1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, getDirectionCheckin: vi.fn(), answerDirectionCheckin: vi.fn(), setTeamStance: vi.fn(), getLeagueWrapped: vi.fn(), getTeamRankings: vi.fn(), getLeagueMatchup: vi.fn() },
  };
});

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const CAL = { season: 2026, status: "in_season", week: 7, playoff_week_start: 15, playoff_teams: 6, trade_deadline: 12, season_over_window_open: false, handled: [] as string[] };
const HALFWAY = {
  ok: true, show: true, reason: "", moment: "midseason", moment_key: "2026:midseason", week: 7, stance: "", stance_label: "",
  options: [], headline: "Midseason: still your direction?", body: "x", keep_label: "Still fits", dismiss_label: "Not now", calendar: CAL,
};

describe("season moments (web)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetDismissedForTests();
    mocked.answerDirectionCheckin.mockResolvedValue({ ok: true, show: false });
    mocked.setTeamStance.mockResolvedValue({ ok: true, stance: "balanced" });
  });

  it("uses the GM Plan stance labels word for word", () => {
    expect(STANCE_CHOICES.map((c) => c.label).sort()).toEqual(TEAM_STANCE_OPTIONS.map((o) => o.label).sort());
  });

  it("halfway asks the three-choice question with no stance set, saves through the stance setter and shows the real plan line", async () => {
    mocked.getDirectionCheckin.mockResolvedValue(HALFWAY);
    render(<DirectionCheckinCard lens="Dynasty" leagueId="L1" leagueName="My League" />);
    expect(await screen.findByText("How do you feel about your team?")).toBeInTheDocument();
    expect(screen.getByText("Halfway · Week 7 of 14")).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["CompetingWin now", "BalancedBoth ways", "RebuildingYouth + picks"]);
    expect(screen.getByText("Pick one to see what changes.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Balanced/ }));
    await waitFor(() => expect(mocked.setTeamStance).toHaveBeenCalledWith("L1", "balanced"));
    expect(await screen.findByText("Stay flexible. Make value-positive trades.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open my GM Plan" }));
    await waitFor(() => expect(mocked.answerDirectionCheckin).toHaveBeenCalledWith("L1", "2026:midseason", "changed"));
    expect(push).toHaveBeenCalledWith("/gm-plan/L1?name=My%20League");
  });

  it("Not now records a dismissal for this season and never blocks", async () => {
    mocked.getDirectionCheckin.mockResolvedValue({ ...HALFWAY, stance: "competing", stance_label: "Competing" });
    render(<DirectionCheckinCard lens="Dynasty" leagueId="L1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    await waitFor(() => expect(mocked.answerDirectionCheckin).toHaveBeenCalledWith("L1", "2026:midseason", "dismissed"));
    expect(mocked.setTeamStance).not.toHaveBeenCalled();
  });

  it("season over omits the tiles it has no data for and opens Season Wrapped", async () => {
    mocked.getDirectionCheckin.mockResolvedValue({
      ok: true, show: false, reason: "not_in_season", calendar: { ...CAL, status: "complete", week: 17, season_over_window_open: true },
    });
    mocked.getLeagueWrapped.mockResolvedValue({ wrapped: { kind: "real", partial: false, season_label: "2026 season", team_name: "T", cards: [{ id: "intro", eyebrow: "", title: "Your season, wrapped", sub: null, pro: false, locked: false, data: { record: "10-5" } }] } });
    render(<DirectionCheckinCard lens="Dynasty" leagueId="L1" />);
    expect(await screen.findByText("Your season in short")).toBeInTheDocument();
    expect(screen.getByText("10-5")).toBeInTheDocument();
    expect(screen.queryByText("How far you went")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See your season recap" }));
    expect(await screen.findByTestId("season-wrapped")).toBeInTheDocument();
    expect(mocked.answerDirectionCheckin).toHaveBeenCalledWith("L1", "2026:season_over", "kept");
  });

  it("season over never shows for a league that has been complete all offseason", async () => {
    mocked.getDirectionCheckin.mockResolvedValue({ ok: true, show: false, reason: "not_in_season", calendar: { ...CAL, status: "complete", week: 17, season_over_window_open: false } });
    const { container } = render(<DirectionCheckinCard lens="Dynasty" leagueId="L1" />);
    await waitFor(() => expect(mocked.getDirectionCheckin).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(mocked.getLeagueWrapped).not.toHaveBeenCalled();
  });

  it("the deadline card shows one week out with week-based copy and records a dismissal once", async () => {
    mocked.getDirectionCheckin.mockResolvedValue({ ok: true, show: false, calendar: { ...CAL, week: 11 } });
    render(<TradeDeadlineCard leagueId="L1" ideas={[]} totalIdeas={0} href="/trade-hub/L1" />);
    expect(await screen.findByText("Trades close after Week 12")).toBeInTheDocument();
    expect(screen.getByText("This is Week 11. You have this week and next to make a deal.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open trade ideas" })).toHaveAttribute("href", "/trade-hub/L1");
    fireEvent.click(screen.getByRole("button", { name: "Close trade deadline reminder" }));
    await waitFor(() => expect(mocked.answerDirectionCheckin).toHaveBeenCalledWith("L1", "2026:deadline_card", "dismissed"));
    expect(mocked.answerDirectionCheckin).toHaveBeenCalledTimes(1);
  });

  it("the deadline card is silent with no real deadline, the wrong week, or after dismissal this season", async () => {
    for (const calendar of [{ ...CAL, week: 11, trade_deadline: null }, { ...CAL, week: 9 }, { ...CAL, week: 11, handled: ["2026:deadline_card"] }]) {
      mocked.getDirectionCheckin.mockResolvedValue({ ok: true, show: false, calendar });
      const { container, unmount } = render(<TradeDeadlineCard leagueId="L1" ideas={[]} totalIdeas={0} href="/x" />);
      await waitFor(() => expect(mocked.getDirectionCheckin).toHaveBeenCalled());
      expect(container.querySelector("[data-testid='trade-deadline-card']")).toBeNull();
      unmount();
    }
  });
});
