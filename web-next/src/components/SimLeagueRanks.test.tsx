import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { board, boardEntry, day, emptyList, leagueSummary, myRank, openList, profile, rankInfo, rankTwists, resultView } from "@/lib/simLeagueFixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getLeagueHome: vi.fn(),
  listMyLeagues: vi.fn(),
  listOpenLeagues: vi.fn(),
  getLeagueRank: vi.fn(),
  getLeagueLeaderboard: vi.fn(),
  getLeagueProfile: vi.fn(),
  reportLeagueProfileName: vi.fn(),
  reportLeagueName: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueLeaderboard, SimLeagueProfile, SimRankCard } from "./SimLeagueRanks";
import { SimLeagueDetail } from "./SimLeaguesContent";

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.listOpenLeagues.mockResolvedValue(openList);
});

function finished(result: unknown) {
  const d = day();
  d.league.status = "complete";
  d.league.phase = "complete";
  d.tonight = null;
  return { ...d, result };
}

describe("season finished", () => {
  it("leads with the grade ring, team, record and finish, then the three rows with the server's sentence", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...resultView() }));
    render(<SimLeagueDetail id={ID} />);
    const card = await screen.findByTestId("season-grade");
    expect(within(card).getByTestId("grade-ring")).toHaveAttribute("data-grade", "A-");
    expect(within(card).getByText("Lakeside Lumberjacks")).toBeInTheDocument();
    expect(within(card).getByText("11-3, runner-up")).toBeInTheDocument();
    expect(within(card).getByText("Lost in the final.")).toBeInTheDocument();
    expect(within(card).getByText("The draft ranked 1st of 12 teams.")).toBeInTheDocument();
    expect(screen.queryByTestId("result-row-trades")).toBeNull();
    // the grade card comes before the older champion card
    expect(card.compareDocumentPosition(screen.getByTestId("final-card")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows Trades with its sentence and no letter only when the server sent it", async () => {
    const r = resultView();
    r.grade.rows.push({ key: "trades", label: "Trades", letter: null, text: "Made 2 trades with AI GMs." });
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...r }));
    render(<SimLeagueDetail id={ID} />);
    const row = await screen.findByTestId("result-row-trades");
    expect(row).toHaveTextContent("Made 2 trades with AI GMs.");
    expect(within(row).queryByTestId("letter-grade")).toBeNull();
  });

  it("explains what moved the rank: shield, before to after, change chip, bar and the three parts", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...resultView() }));
    render(<SimLeagueDetail id={ID} />);
    const card = await screen.findByTestId("rank-moved");
    expect(within(card).getByText("What moved your rank")).toBeInTheDocument();
    expect(within(card).getByText("Silver III 38 to 62")).toBeInTheDocument();
    expect(within(card).getByTestId("rank-shield")).toHaveAttribute("data-metal", "Silver");
    expect(within(card).getByTestId("rank-change")).toHaveAttribute("data-delta", "up");
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "62");
    expect(within(card).getByTestId("part-record")).toHaveTextContent("+12");
    expect(within(card).getByTestId("part-playoffs")).toHaveTextContent("+8");
    expect(within(card).getByTestId("part-draft")).toHaveTextContent("+4");
    expect(screen.queryByTestId("rank-ai-line")).toBeNull();
  });

  it("makes a point loss neutral, not red, and says when an AI GM ran the seat", async () => {
    const r = resultView({ points: { record: -3, playoffs: 0, draft: 0, total: -3, autopilot: true, reason: "ai_gm_ran_seat" }, rank: { before: rankInfo(362), after: rankInfo(359), points_change: -3, moved: "same" } });
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...r }));
    render(<SimLeagueDetail id={ID} />);
    const chip = await screen.findByTestId("rank-change");
    expect(chip).toHaveAttribute("data-tone", "neutral");
    expect(chip).toHaveTextContent("-3");
    expect(screen.queryByTestId("rank-change")?.getAttribute("data-delta")).toBeNull();
    expect(screen.getByTestId("rank-ai-line")).toHaveTextContent("An AI GM ran your team most nights");
  });

  it("offers to join the next league while sign-up is open", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...resultView() }));
    render(<SimLeagueDetail id={ID} />);
    const link = await screen.findByRole("link", { name: "Join Ranked Jan 4" });
    expect(link).toHaveAttribute("href", `/sim-leagues/${ID}`);
  });

  it("gives the date when no league is open, and Try again when the read failed", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: true, ...resultView() }));
    apiMock.listOpenLeagues.mockResolvedValue(emptyList);
    const first = render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("next-league-date")).toHaveTextContent(/The next league opens for sign-up/);
    first.unmount();
    apiMock.listOpenLeagues.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(openList);
    render(<SimLeagueDetail id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("link", { name: "Join Ranked Jan 4" })).toBeInTheDocument();
  });

  it("says the grade is being worked out when it is not ready", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished({ ready: false }));
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Your grade is being worked out")).toBeInTheDocument();
    expect(screen.queryByTestId("season-grade")).toBeNull();
    // it reads again when the person comes back
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(apiMock.getLeagueHome).toHaveBeenCalledTimes(2));
  });

  it("is the page as it is today when there is no result", async () => {
    apiMock.getLeagueHome.mockResolvedValue(finished(null));
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("final-card")).toBeInTheDocument();
    expect(screen.queryByText("Season grade")).toBeNull();
    expect(screen.queryByText("Your grade is being worked out")).toBeNull();
  });
});

describe("my rank card", () => {
  it("shows the shield, rank, points to the next step and place, and opens the leaderboard", async () => {
    apiMock.getLeagueRank.mockResolvedValue(myRank());
    render(<SimRankCard />);
    const card = await screen.findByTestId("rank-card");
    expect(card).toHaveTextContent("Silver III");
    expect(card).toHaveTextContent("62 of 100 to Silver II");
    expect(card).toHaveTextContent("Place 214 this season");
    fireEvent.click(screen.getByRole("button", { name: /Open the leaderboard/ }));
    expect(push).toHaveBeenCalledWith("/sim-leagues/leaderboard");
  });

  it("says this season's twist and next season's, and nothing in a Classic season or when the server sent none", async () => {
    apiMock.getLeagueRank.mockResolvedValue(myRank({ twists: rankTwists }));
    const first = render(<SimRankCard />);
    const twists = await screen.findByTestId("rank-twists");
    expect(twists).toHaveTextContent("This season: Superflex.");
    expect(twists).toHaveTextContent("Next season: Tight end bonus.");
    first.unmount();
    apiMock.getLeagueRank.mockResolvedValue(myRank({ twists: { this: null, next: rankTwists.next } }));
    const classic = render(<SimRankCard />);
    expect(await screen.findByTestId("rank-twists")).not.toHaveTextContent("This season");
    classic.unmount();
    apiMock.getLeagueRank.mockResolvedValue(myRank());
    render(<SimRankCard />);
    expect(await screen.findByTestId("rank-card")).toBeInTheDocument();
    expect(screen.queryByTestId("rank-twists")).toBeNull();
  });

  it("says No rank yet for a new person", async () => {
    apiMock.getLeagueRank.mockResolvedValue(myRank({ has_rank: false, rank: rankInfo(0), points: 0, last_result: null, place: { season: null, all_time: null } }));
    render(<SimRankCard />);
    expect(await screen.findByText("No rank yet")).toBeInTheDocument();
    expect(screen.getByText("Finish a ranked league to get one.")).toBeInTheDocument();
  });

  it("hides on a 404 and shows Try again on any other failure", async () => {
    apiMock.getLeagueRank.mockRejectedValue({ status: 404 });
    const off = render(<SimRankCard />);
    await waitFor(() => expect(apiMock.getLeagueRank).toHaveBeenCalled());
    await act(async () => {});
    expect(off.container).toBeEmptyDOMElement();
    off.unmount();
    apiMock.getLeagueRank.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(myRank());
    render(<SimRankCard />);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("rank-card")).toBeInTheDocument();
  });
});

describe("leaderboard", () => {
  it("lists place, team, shield and points, with the people-only note, and opens a profile only by public id", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValue(board());
    render(<SimLeagueLeaderboard />);
    const rows = await screen.findAllByTestId("board-row");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("1. Ironbark Ferrets");
    expect(rows[0]).toHaveTextContent("2,150");
    expect(within(rows[0]).getByTestId("rank-shield")).toBeInTheDocument();
    expect(screen.getByText("People only. Bots never appear here.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/@/);
    fireEvent.click(rows[1]);
    expect(push).toHaveBeenCalledWith("/sim-leagues/profile/pub-2");
  });

  it("does not link a row the server gave no public id for", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValue(board({ entries: [boardEntry(1, { public_id: null })] }));
    render(<SimLeagueLeaderboard />);
    const row = await screen.findByTestId("board-row");
    expect(row.tagName).not.toBe("BUTTON");
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("pins the own row unless it is already in the list", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValue(board({ you: boardEntry(214, { is_you: true, team_name: "Lakeside Lumberjacks" }) }));
    const first = render(<SimLeagueLeaderboard />);
    expect(await screen.findByText("Your place")).toBeInTheDocument();
    expect(screen.getByText("214. Lakeside Lumberjacks")).toBeInTheDocument();
    first.unmount();
    apiMock.getLeagueLeaderboard.mockResolvedValue(board({ entries: [boardEntry(1), boardEntry(2, { is_you: true, public_id: "pub-me" })], you: boardEntry(2, { is_you: true, public_id: "pub-me" }) }));
    render(<SimLeagueLeaderboard />);
    await screen.findAllByTestId("board-row");
    expect(screen.queryByText("Your place")).toBeNull();
  });

  it("pages with Show more and never doubles a row", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValueOnce(board({ page: 1, pages: 2, entries: [boardEntry(1), boardEntry(2)] })).mockResolvedValueOnce(board({ page: 2, pages: 2, entries: [boardEntry(2), boardEntry(3)] }));
    render(<SimLeagueLeaderboard />);
    await screen.findAllByTestId("board-row");
    const more = screen.getByRole("button", { name: "Show more" });
    fireEvent.click(more);
    fireEvent.click(more);
    await waitFor(() => expect(screen.getAllByTestId("board-row")).toHaveLength(3));
    expect(apiMock.getLeagueLeaderboard).toHaveBeenCalledTimes(2);
    expect(apiMock.getLeagueLeaderboard).toHaveBeenLastCalledWith("season", 2, 25);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("keeps the rows and offers Try again when a later page fails", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValueOnce(board({ pages: 2 })).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(board({ page: 2, pages: 2, entries: [boardEntry(6)] }));
    render(<SimLeagueLeaderboard />);
    await screen.findAllByTestId("board-row");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.getAllByTestId("board-row")).toHaveLength(6));
  });

  it("a late answer for one tab never lands under the other", async () => {
    let resolveSeason: (v: unknown) => void = () => {};
    apiMock.getLeagueLeaderboard.mockImplementation((scope: string) =>
      scope === "season" ? new Promise((r) => { resolveSeason = r; }) : Promise.resolve(board({ scope: "all_time", season: null, entries: [boardEntry(1, { team_name: "All Time Team" })] })),
    );
    render(<SimLeagueLeaderboard />);
    fireEvent.click(screen.getByRole("tab", { name: "All time" }));
    expect(await screen.findByText("1. All Time Team")).toBeInTheDocument();
    await act(async () => { resolveSeason(board({ entries: [boardEntry(1, { team_name: "Season Team" })] })); });
    expect(screen.queryByText("1. Season Team")).toBeNull();
    expect(screen.getByText("1. All Time Team")).toBeInTheDocument();
  });

  it("has an empty state before anyone has a result, and Try again on a failure instead of an empty state", async () => {
    apiMock.getLeagueLeaderboard.mockResolvedValue(board({ entries: [], total: 0, ranked_people: 0, season: null }));
    const first = render(<SimLeagueLeaderboard />);
    expect(await screen.findByText("No ranks yet")).toBeInTheDocument();
    first.unmount();
    apiMock.getLeagueLeaderboard.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(board());
    render(<SimLeagueLeaderboard />);
    expect(screen.queryByText("No ranks yet")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect((await screen.findAllByTestId("board-row")).length).toBe(5);
  });

  it("hides everything when the server answers 404", async () => {
    apiMock.getLeagueLeaderboard.mockRejectedValue({ status: 404 });
    render(<SimLeagueLeaderboard />);
    expect(await screen.findByText("Ranked leagues are not open yet")).toBeInTheDocument();
    expect(screen.queryByText(/Try again/)).toBeNull();
  });
});

describe("public profile", () => {
  it("shows the team, rank, since date, the four numbers and the badges, with no handle", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile());
    render(<SimLeagueProfile publicId="pub-1" />);
    const card = await screen.findByTestId("profile-card");
    expect(card).toHaveTextContent("Lakeside Lumberjacks");
    expect(card).toHaveTextContent("Silver III · since Nov 2026");
    expect(within(card).getByTestId("stat-leagues")).toHaveTextContent("9");
    expect(within(card).getByTestId("stat-titles")).toHaveTextContent("1");
    expect(within(card).getByTestId("stat-finish")).toHaveTextContent("Champion");
    expect(within(card).getByTestId("stat-grade")).toHaveTextContent("A");
    expect(screen.getByText("5 earned")).toBeInTheDocument();
    expect(screen.getAllByTestId("badge-row")).toHaveLength(4);
    expect(screen.getAllByText("Dec 2026").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/@/);
    fireEvent.click(screen.getByRole("button", { name: "Show all 5" }));
    expect(screen.getAllByTestId("badge-row")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Show fewer" })).toBeInTheDocument();
  });

  it("reports another person's name with the reason picker, once at a time", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile());
    apiMock.reportLeagueProfileName.mockResolvedValue({ ok: true, reason: "" });
    render(<SimLeagueProfile publicId="pub-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Report this team name" }));
    const send = screen.getByRole("button", { name: "Send report" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send report" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(apiMock.reportLeagueProfileName).toHaveBeenCalledTimes(1));
    expect(apiMock.reportLeagueProfileName).toHaveBeenCalledWith("pub-1", "offensive");
    expect(await screen.findByText(/Thanks\. You will not see that name again/)).toBeInTheDocument();
  });

  it("has no report button on your own profile, on a hidden name, or after you reported it", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile({ is_you: true, report: null }));
    const a = render(<SimLeagueProfile publicId="pub-1" />);
    await screen.findByTestId("profile-card");
    expect(screen.queryByRole("button", { name: "Report this team name" })).toBeNull();
    a.unmount();
    apiMock.getLeagueProfile.mockResolvedValue(profile({ name_hidden: true, team_name: "Hidden name" }));
    const b = render(<SimLeagueProfile publicId="pub-1" />);
    await screen.findByTestId("profile-card");
    expect(screen.queryByRole("button", { name: "Report this team name" })).toBeNull();
    b.unmount();
    apiMock.getLeagueProfile.mockResolvedValue(profile({ report: { already_reported: true } }));
    render(<SimLeagueProfile publicId="pub-1" />);
    expect(await screen.findByText(/You reported this name/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report this team name" })).toBeNull();
  });

  it("shows None yet and the Daily Season numbers for a person who only plays dailies", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile({ leagues_finished: 0, titles: 0, best_finish: null, best_grade: null, daily_finished: 5, daily_titles: 2 }));
    render(<SimLeagueProfile publicId="pub-1" />);
    await screen.findByTestId("profile-card");
    expect(screen.getByTestId("stat-finish")).toHaveTextContent("None yet");
    expect(screen.getByTestId("stat-grade")).toHaveTextContent("None yet");
    expect(screen.getByTestId("stat-daily")).toHaveTextContent("5");
    expect(screen.getByTestId("stat-daily")).toHaveTextContent("Daily Seasons");
    expect(screen.getByTestId("stat-daily-titles")).toHaveTextContent("2");
  });

  it("shows no Daily Season numbers when the person has none", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile({ daily_finished: 0, daily_titles: 0 }));
    render(<SimLeagueProfile publicId="pub-1" />);
    await screen.findByTestId("profile-card");
    expect(screen.queryByTestId("stat-daily")).toBeNull();
  });

  it("says You reported this name even though the name now reads Hidden name", async () => {
    apiMock.getLeagueProfile.mockResolvedValue(profile({ name_hidden: true, team_name: "Hidden name", report: { already_reported: true } }));
    render(<SimLeagueProfile publicId="pub-1" />);
    expect(await screen.findByText(/You reported this name/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report this team name" })).toBeNull();
  });

  it("says when the team is not found, shows Try again on a failure and hides on a 404", async () => {
    apiMock.getLeagueProfile.mockResolvedValue({ ok: false, reason: "profile_not_found" });
    const a = render(<SimLeagueProfile publicId="x" />);
    expect(await screen.findByText("Team not found")).toBeInTheDocument();
    a.unmount();
    apiMock.getLeagueProfile.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(profile());
    const b = render(<SimLeagueProfile publicId="pub-1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("profile-card")).toBeInTheDocument();
    b.unmount();
    apiMock.getLeagueProfile.mockRejectedValue({ status: 404 });
    render(<SimLeagueProfile publicId="pub-1" />);
    expect(await screen.findByText("Ranked leagues are not open yet")).toBeInTheDocument();
  });
});
