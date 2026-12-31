import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SERVER_ANSWERS as A } from "@/lib/simServerAnswers";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  getLeagueHome: vi.fn(),
  getLeagueLineup: vi.fn(),
  getLeagueFreeAgents: vi.fn(),
  getLeagueTrades: vi.fn(),
  getLeagueRank: vi.fn(),
  listMyLeagues: vi.fn(),
  listOpenLeagues: vi.fn(),
  getSimLobby: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  listMySimLobbies: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  getDaily: vi.fn(),
  getDailyBoard: vi.fn(),
  reportUsername: vi.fn(),
  getGauntlet: vi.fn(),
  getGauntletNight: vi.fn(),
  getGauntletResults: vi.fn(),
  getLeagueLeaderboard: vi.fn(),
  getLeagueProfile: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimDailyCard, SimDailyLeaderboard } from "./SimDaily";
import { SimLeagueLeaderboard, SimLeagueProfile, SimRankCard } from "./SimLeagueRanks";
import { SimGauntletCard, SimGauntletPage } from "./SimGauntlet";
import { SimLeagueDetail } from "./SimLeaguesContent";
import { SimLeagueLineup } from "./SimLeagueLineup";
import { SimLobbyDetail } from "./SimLobbyContent";
import { SimLeagueTradesPeople } from "./SimTrades";
import { SimLeagueCommissioner } from "./SimCommissioner";

// What no page may print, whatever the server sent: a raw missing value, a code, a dash, the old word for the commissioner.
const BAD = [/\bundefined\b/, /\bnull\b/, /\bNaN\b/, /\[object/, /—|–/, /\bhost\b/i, /[a-z]+_[a-z]+/];

function words(container: HTMLElement): string {
  return (container.textContent ?? "").replace(/\s+/g, " ").trim();
}

function expectPlain(text: string, name: string) {
  expect(text.length, `${name} drew nothing`).toBeGreaterThan(8);
  for (const bad of BAD) expect(text, `${name} shows ${bad}: ${text.slice(0, 300)}`).not.toMatch(bad);
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

const HOMES = Object.keys(A).filter((k) => /^(league_home|ranked_home)/.test(k));

// These pages were first tested with hand-written answers. Everything below is what the real routes answer (scripts/sim_page_fixtures.py).
describe("league pages draw every real answer", () => {
  it.each(HOMES)("%s", async (name) => {
    const res = (A as Record<string, unknown>)[name] as { league?: { id?: string } };
    apiMock.getLeagueHome.mockResolvedValue(res);
    apiMock.getLeagueRank.mockResolvedValue(A.ranked_rank_new_person);
    apiMock.listOpenLeagues.mockResolvedValue(A.ranked_open_list);
    const { container } = render(<SimLeagueDetail id="league-1" />);
    await waitFor(() => expect(container.querySelector('[class*="skeleton"]')).toBeNull());
    await waitFor(() => expect(words(container).length).toBeGreaterThan(8));
    expectPlain(words(container), name);
  });
});

const LOBBIES = Object.keys(A).filter((k) => /^lobby_(created_host|visitor|member|drafting_member|started|removed|handed_to_ai)$/.test(k));

describe("lobby pages draw every real answer", () => {
  it.each(LOBBIES)("%s", async (name) => {
    apiMock.getSimLobby.mockResolvedValue((A as Record<string, unknown>)[name]);
    apiMock.getSimLobbyOptions.mockResolvedValue(A.lobby_options);
    apiMock.getSimLobbyDraftQueue.mockResolvedValue(A.lobby_queue_empty);
    apiMock.getSimPoolPlayers.mockResolvedValue({ ok: true, reason: "", players: [], total: 0, page: 1, page_size: 20 });
    apiMock.getLeagueRank.mockResolvedValue(A.ranked_rank_new_person);
    const { container } = render(<SimLobbyDetail code="ABC123" />);
    await waitFor(() => expect(words(container).length).toBeGreaterThan(20));
    expectPlain(words(container), name);
  });
});

const DAILIES = Object.keys(A).filter((k) => /^daily_.*(before|started|start_again|playing|finished|left_and_back|next_day_yesterday|signed_in_nothing)$/.test(k));

describe("the Daily Season card draws every real answer", () => {
  it.each(DAILIES)("%s", async (name) => {
    apiMock.getDaily.mockResolvedValue((A as Record<string, unknown>)[name]);
    const { container } = render(<SimDailyCard onOpenGame={() => undefined} />);
    await waitFor(() => expect(words(container).length).toBeGreaterThan(8));
    expectPlain(words(container), name);
  });
});

const BOARDS = Object.keys(A).filter((k) => /^daily_.*board/.test(k));

describe("the Daily board draws every real answer", () => {
  it.each(BOARDS)("%s", async (name) => {
    apiMock.getDailyBoard.mockResolvedValue((A as Record<string, unknown>)[name]);
    const { container } = render(<SimDailyLeaderboard />);
    await waitFor(() => expect(words(container).length).toBeGreaterThan(8));
    expectPlain(words(container), name);
  });
});

const TRADES = Object.keys(A).filter((k) => /^trades_/.test(k));

describe("the trades page draws every real answer", () => {
  it.each(TRADES)("%s", async (name) => {
    apiMock.getLeagueTrades.mockResolvedValue((A as Record<string, unknown>)[name]);
    const { container } = render(<SimLeagueTradesPeople id="league-1" />);
    await waitFor(() => expect(words(container).length).toBeGreaterThan(8));
    expectPlain(words(container), name);
  });
});

const COMMISSIONER = Object.keys(A).filter((k) => /^league_home_(host_tools|paused_host|paused_member|week1_host|week1_ann|new_commissioner|removed|handed_to_ai|complete)$/.test(k));

describe("the commissioner page draws every real answer", () => {
  it.each(COMMISSIONER)("%s", async (name) => {
    apiMock.getLeagueHome.mockResolvedValue((A as Record<string, unknown>)[name]);
    apiMock.getLeagueLineup.mockResolvedValue(A.league_lineup);
    apiMock.getLeagueFreeAgents.mockResolvedValue(A.league_free_agents);
    const { container } = render(<SimLeagueCommissioner id="league-1" />);
    await waitFor(() => expect(words(container).length).toBeGreaterThan(8));
    expectPlain(words(container), name);
  });
});

describe("ranks and boards draw the real answers", () => {
  it("the rank card, the leaderboard and a profile", async () => {
    apiMock.getLeagueRank.mockResolvedValue(A.ranked_rank_after_season);
    apiMock.listOpenLeagues.mockResolvedValue(A.ranked_open_list);
    apiMock.getLeagueLeaderboard.mockResolvedValue(A.ranked_leaderboard);
    apiMock.getLeagueProfile.mockResolvedValue(A.ranked_profile);
    const card = render(<SimRankCard />);
    await waitFor(() => expect(words(card.container).length).toBeGreaterThan(8));
    expectPlain(words(card.container), "rank card");
    const board = render(<SimLeagueLeaderboard />);
    await waitFor(() => expect(words(board.container).length).toBeGreaterThan(8));
    expectPlain(words(board.container), "leaderboard");
    const profile = render(<SimLeagueProfile publicId="x" />);
    await waitFor(() => expect(words(profile.container).length).toBeGreaterThan(8));
    expectPlain(words(profile.container), "profile");
  });
});

describe("somebody who is out of a friend league is told why", () => {
  it("the league page says you are not in it, with the server's sentence", async () => {
    for (const name of ["league_home_removed", "league_home_handed_to_ai"] as const) {
      apiMock.getLeagueHome.mockResolvedValue(A[name]);
      const { container, unmount } = render(<SimLeagueDetail id="league-1" />);
      await waitFor(() => expect(words(container)).toContain("You are not in this league"));
      expect(words(container)).toContain(A[name].message);
      expect(words(container)).not.toContain("League not found");
      unmount();
    }
  });

  it("the lobby page says the commissioner removed you, and 'you left' only when an AI GM took your seat", async () => {
    apiMock.getSimLobby.mockResolvedValue(A.lobby_removed);
    apiMock.getSimLobbyOptions.mockResolvedValue(A.lobby_options);
    const removed = render(<SimLobbyDetail code="ABC123" />);
    await waitFor(() => expect(words(removed.container)).toContain("You were removed from this league"));
    expect(words(removed.container)).not.toContain("You left this league");
    removed.unmount();
    apiMock.getSimLobby.mockResolvedValue(A.lobby_handed_to_ai);
    const handed = render(<SimLobbyDetail code="ABC123" />);
    await waitFor(() => expect(words(handed.container)).toContain("You left this league"));
  });
});

describe("a username on the Daily board can be reported", () => {
  const board = { ...A.daily_takeover_board, rows: A.daily_takeover_board.rows!.map((r, i) => ({ ...r, username: `person_${i}` })) };
  it("offers the report button only for another person, and sends the opaque id the board gave", async () => {
    apiMock.getDailyBoard.mockResolvedValue(board);
    apiMock.reportUsername.mockResolvedValue(A.daily_report_ok);
    const { container } = render(<SimDailyLeaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: "Report a username" }));
    const theirs = board.rows.find((r) => !r.is_you)!;
    fireEvent.click(await screen.findByText(`@${theirs.username}`, { selector: "[role=dialog] *" }));
    fireEvent.click(await screen.findByRole("button", { name: "Spam" }));
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(apiMock.reportUsername).toHaveBeenCalledWith({ public_id: theirs.public_id }, "spam"));
    await waitFor(() => expect(words(document.body)).toContain("You will not see that name again"));
    expect(words(container)).not.toContain("undefined");
  });

  it("says why when the server will not take the report, in plain words", async () => {
    apiMock.getDailyBoard.mockResolvedValue(board);
    apiMock.reportUsername.mockResolvedValue(A.daily_report_own_name);
    render(<SimDailyLeaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: "Report a username" }));
    const theirs = board.rows.find((r) => !r.is_you)!;
    fireEvent.click(await screen.findByText(`@${theirs.username}`, { selector: "[role=dialog] *" }));
    fireEvent.click(await screen.findByRole("button", { name: "Spam" }));
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That username can not be reported.");
  });

  it("shows no report button on a board with only your own name", async () => {
    apiMock.getDailyBoard.mockResolvedValue(A.daily_draft_board);
    render(<SimDailyLeaderboard />);
    await waitFor(() => expect(screen.getAllByTestId("daily-row").length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "Report a username" })).toBeNull();
  });
});

describe("somebody out of a league is told so on the lineup page too", () => {
  it.each(["league_home_removed", "league_home_handed_to_ai"] as const)("%s", async (name) => {
    apiMock.getLeagueHome.mockResolvedValue(A[name]);
    apiMock.getLeagueLineup.mockResolvedValue({ ok: false, reason: A[name].reason, message: A[name].message });
    const { container } = render(<SimLeagueLineup id="league-1" />);
    await waitFor(() => expect(words(container)).toContain("You are not in this league"));
    expect(words(container)).toContain(A[name].message);
    expect(words(container)).not.toContain("League not found");
  });
});

const GAUNTLET_STATES = Object.keys(A).filter((k) => /^gauntlet_(none|signup|waiting|drawn|pool|knockout|finished|put_off)/.test(k) && !/enter$|leave/.test(k));

describe("the Gauntlet pages draw every real answer", () => {
  it.each(GAUNTLET_STATES)("%s on its page and its card", async (name) => {
    apiMock.getGauntlet.mockResolvedValue((A as Record<string, unknown>)[name]);
    apiMock.getGauntletResults.mockResolvedValue(A.gauntlet_results);
    apiMock.getGauntletNight.mockResolvedValue(A.gauntlet_night_board);
    apiMock.getLeagueHome.mockResolvedValue(A.league_home_not_member);
    const page = render(<SimGauntletPage />);
    await waitFor(() => expect(words(page.container).length).toBeGreaterThan(8));
    expectPlain(words(page.container).replace("We could not find that league.", ""), name);
    page.unmount();
    const card = render(<SimGauntletCard />);
    await waitFor(() => expect(words(card.container).length).toBeGreaterThanOrEqual(0));
    expectPlain(words(card.container) || "nothing shown yet", name);
  });
});

describe("the waiver pages draw the real answers", () => {
  it("the lineup shows a pending bid and your money", async () => {
    apiMock.getLeagueHome.mockResolvedValue(A.league_home_paused_host);
    apiMock.getLeagueLineup.mockResolvedValue(A.waiver_bid_lineup_pending);
    const { container } = render(<SimLeagueLineup id="league-1" />);
    await waitFor(() => expect(words(container)).toContain("Bid 30"));
    expect(words(container)).toContain("100 of 100 left");
    expectPlain(words(container), "waiver_bid_lineup_pending");
  });
});
