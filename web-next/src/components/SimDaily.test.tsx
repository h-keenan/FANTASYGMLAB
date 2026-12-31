import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DAILY_FIXTURE_NOW,
  DAILY_GAME_ID,
  TODAY_DAY,
  YESTERDAY_GAME_ID,
  dailyAbandoned,
  dailyBoard,
  dailyBoardEmpty,
  dailyBoardPageOne,
  dailyBoardPageTwo,
  dailyBoardYesterday,
  dailyDraftDay,
  dailyDraftFinished,
  dailyDraftPlaying,
  dailyFinished,
  dailyFinishedLate,
  dailyFinishedLoss,
  dailyFinishedPending,
  dailyNotStarted,
  dailyPlaying,
  dailyRescue,
  dailyStartedNow,
  dailyStarting,
  dailyWithYesterday,
} from "@/lib/simDailyFixtures";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const apiMock = vi.hoisted(() => ({ getDaily: vi.fn(), startDaily: vi.fn(), getDailyBoard: vi.fn() }));
const gate = vi.hoisted(() => vi.fn(async (run: () => Promise<void> | void) => { await run(); return true; }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gate }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimDailyCard, SimDailyFinal, SimDailyLeaderboard } from "./SimDaily";

const off = () => Object.assign(new Error("Not found"), { status: 404 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DAILY_FIXTURE_NOW);
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});
afterEach(() => vi.useRealTimers());

describe("the Daily Season card", () => {
  it("not started: title, mode, theme text, the time left and one main button", async () => {
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    const card = await screen.findByTestId("daily-card");
    expect(card).toHaveAttribute("data-kind", "start");
    expect(within(card).getByTestId("daily-title")).toHaveTextContent("The Quarterback Room");
    expect(within(card).getByTestId("daily-mode")).toHaveTextContent("Takeover");
    expect(within(card).getByTestId("daily-theme")).toHaveTextContent("A deep passing offense");
    expect(within(card).getByTestId("daily-left")).toHaveTextContent("33h 0m left to be ranked");
    expect(within(card).queryByTestId("daily-streak")).toBeNull();
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    expect(within(card).getByRole("button", { name: "Play today's season" })).toBeInTheDocument();
  });

  it("shows the Rescue label", async () => {
    apiMock.getDaily.mockResolvedValue(dailyRescue);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByTestId("daily-mode")).toHaveTextContent("Rescue");
  });

  it("Draft day: the mode, one sentence, your seat and the rounds, and a draft button instead of a strength", async () => {
    apiMock.getDaily.mockResolvedValue(dailyDraftDay);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    const card = await screen.findByTestId("daily-card");
    expect(within(card).getByTestId("daily-mode")).toHaveTextContent("Draft day");
    expect(within(card).getByTestId("daily-theme")).toHaveTextContent("Draft from the same pool as everyone else");
    expect(within(card).getByTestId("daily-seat")).toHaveTextContent("You pick 5th of 12 \u00b7 14 rounds");
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(card).getByRole("button", { name: "Start today's draft" }));
    expect(await screen.findByTestId("daily-start-sheet")).toHaveTextContent("Picks cannot be undone");
  });

  it("Draft day: Continue while drafting, and the finished result reads like any other mode", async () => {
    const open = vi.fn();
    apiMock.getDaily.mockResolvedValue(dailyDraftPlaying);
    const a = render(<SimDailyCard onOpenGame={open} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(open).toHaveBeenCalledWith(DAILY_GAME_ID);
    a.unmount();
    apiMock.getDaily.mockResolvedValue(dailyDraftFinished);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByTestId("daily-result-line")).toHaveTextContent("9-5, Semifinal");
  });

  it("playing: Continue opens the game and the streak shows from one day", async () => {
    const open = vi.fn();
    apiMock.getDaily.mockResolvedValue(dailyPlaying);
    render(<SimDailyCard onOpenGame={open} />);
    expect(await screen.findByTestId("daily-streak")).toHaveTextContent("3 day streak");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(open).toHaveBeenCalledWith(DAILY_GAME_ID);
    expect(apiMock.startDaily).not.toHaveBeenCalled();
  });

  it("starting: Continue finishes setting the game up (the same game) and then opens it", async () => {
    const open = vi.fn();
    apiMock.getDaily.mockResolvedValue(dailyStarting);
    apiMock.startDaily.mockResolvedValue(dailyStartedNow);
    render(<SimDailyCard onOpenGame={open} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(DAILY_GAME_ID));
    expect(apiMock.startDaily).toHaveBeenCalledWith();
  });

  it("finished: the result, the rank move and See the leaderboard", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinished);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    const result = await screen.findByTestId("daily-result");
    expect(result).toHaveAttribute("data-state", "ready");
    expect(within(result).getByTestId("daily-result-line")).toHaveTextContent("12-5, Champion");
    expect(within(result).getByTestId("rank-change")).toHaveAttribute("data-delta", "up");
    expect(within(result).getByTestId("daily-rank-moved")).toHaveTextContent("Bronze I 40 to 50");
    expect(screen.getByTestId("daily-streak")).toHaveTextContent("4 day streak");
    expect(screen.queryByTestId("daily-left")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "See the leaderboard" }));
    expect(push).toHaveBeenCalledWith("/sim-daily/leaderboard");
  });

  it("finished but the rank row is not written yet: says it is being worked out", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinishedPending);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByTestId("daily-rank-pending")).toHaveTextContent("Your rank change is being worked out");
    expect(screen.queryByTestId("rank-change")).toBeNull();
  });

  it("finished late: says why it is not ranked", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinishedLate);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByTestId("daily-unranked")).toHaveTextContent("Finished more than 48 hours");
    expect(screen.queryByTestId("daily-rank-pending")).toBeNull();
  });

  it("a points loss is neutral, never red", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinishedLoss);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    const chip = await screen.findByTestId("rank-change");
    expect(chip).toHaveAttribute("data-tone", "neutral");
    expect(chip).toHaveAccessibleName("Down 3 points");
  });

  it("a deleted game leaves the try used and no button", async () => {
    apiMock.getDaily.mockResolvedValue(dailyAbandoned);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByTestId("daily-used")).toHaveTextContent("Today's try is used");
    expect(within(screen.getByTestId("daily-card")).queryByRole("button")).toBeNull();
  });

  it("offers a smaller row to finish yesterday's season while it can still count", async () => {
    const open = vi.fn();
    apiMock.getDaily.mockResolvedValue(dailyWithYesterday);
    render(<SimDailyCard onOpenGame={open} />);
    const row = await screen.findByTestId("daily-yesterday");
    expect(row).toHaveTextContent("Finish yesterday's season");
    expect(row).toHaveTextContent("9h 0m left to be ranked");
    fireEvent.click(row);
    expect(open).toHaveBeenCalledWith(YESTERDAY_GAME_ID);
  });

  it("has no yesterday row when there is nothing to finish", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinished);
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    await screen.findByTestId("daily-card");
    expect(screen.queryByTestId("daily-yesterday")).toBeNull();
  });

  it("hides entirely on a 404 and on missing tables", async () => {
    apiMock.getDaily.mockRejectedValue(off());
    const a = render(<SimDailyCard onOpenGame={vi.fn()} />);
    await waitFor(() => expect(apiMock.getDaily).toHaveBeenCalled());
    await act(async () => {});
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();
    apiMock.getDaily.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable" });
    const b = render(<SimDailyCard onOpenGame={vi.fn()} />);
    await act(async () => {});
    expect(b.container).toBeEmptyDOMElement();
  });

  it("shows a compact error with Try again on any other failure, never an empty state", async () => {
    apiMock.getDaily.mockRejectedValueOnce(Object.assign(new Error("boom"), { status: 500 }));
    render(<SimDailyCard onOpenGame={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("daily-card")).toBeInTheDocument();
  });
});

describe("starting from the card", () => {
  async function openSheet() {
    render(<SimDailyCard onOpenGame={open} />);
    fireEvent.click(await screen.findByRole("button", { name: "Play today's season" }));
    return await screen.findByTestId("daily-start-sheet");
  }
  const open = vi.fn();

  it("starts without asking for a team name and opens the game", async () => {
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    apiMock.startDaily.mockResolvedValue(dailyStartedNow);
    const sheet = await openSheet();
    expect(within(sheet).queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start the season" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(DAILY_GAME_ID));
    expect(apiMock.startDaily).toHaveBeenCalledWith();
  });

  it("a double tap starts once and opens one game", async () => {
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    let release: (v: unknown) => void = () => {};
    apiMock.startDaily.mockReturnValue(new Promise((r) => { release = r; }));
    await openSheet();
    const go = screen.getByRole("button", { name: "Start the season" });
    fireEvent.click(go);
    fireEvent.click(go);
    await act(async () => release(dailyStartedNow));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(apiMock.startDaily).toHaveBeenCalledTimes(1);
  });

  it("shows the server's message for a refused start and lets you try again with the same game", async () => {
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    apiMock.startDaily.mockRejectedValueOnce(Object.assign(new Error("The day is closed."), { status: 422 }));
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Start the season" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The day is closed.");
    expect(open).not.toHaveBeenCalled();
    apiMock.startDaily.mockResolvedValue(dailyStartedNow);
    fireEvent.click(screen.getByRole("button", { name: "Start the season" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(DAILY_GAME_ID));
  });

  it("reads again instead of starting when the day rolled over while the page was open", async () => {
    apiMock.getDaily.mockResolvedValue(dailyNotStarted);
    await openSheet();
    vi.setSystemTime(Date.parse(TODAY_DAY.next_opens_at) + 1000);
    apiMock.getDaily.mockResolvedValue({ ...dailyNotStarted, day: { ...TODAY_DAY, day_key: "2027-01-06", next_opens_at: "2027-01-07T00:00:00Z", counts_until: "2027-01-08T00:00:00Z" } });
    fireEvent.click(screen.getByRole("button", { name: "Start the season" }));
    expect(await screen.findByText("A new day started. Here is today's season.")).toBeInTheDocument();
    expect(apiMock.startDaily).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("the finished daily game", () => {
  it("shows the result and one main button to the board", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinished);
    render(<SimDailyFinal gameId={DAILY_GAME_ID} />);
    const box = await screen.findByTestId("daily-final");
    expect(within(box).getByTestId("daily-result-line")).toHaveTextContent("12-5, Champion");
    expect(within(box).getByRole("link", { name: "See the leaderboard" })).toHaveAttribute("href", "/sim-daily/leaderboard");
    expect(within(box).getByRole("progressbar")).toBeInTheDocument();
  });

  it("says the rank change is being worked out, and re-reads when you come back", async () => {
    apiMock.getDaily.mockResolvedValue(dailyFinishedPending);
    render(<SimDailyFinal gameId={DAILY_GAME_ID} />);
    expect(await screen.findByTestId("daily-rank-pending")).toBeInTheDocument();
    apiMock.getDaily.mockResolvedValue(dailyFinished);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(await screen.findByTestId("daily-rank-moved")).toBeInTheDocument();
    expect(screen.queryByTestId("daily-rank-pending")).toBeNull();
  });

  it("draws nothing on a 404 and shows Try again on a failure", async () => {
    apiMock.getDaily.mockRejectedValue(off());
    const a = render(<SimDailyFinal gameId={DAILY_GAME_ID} />);
    await act(async () => {});
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();
    apiMock.getDaily.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    render(<SimDailyFinal gameId={DAILY_GAME_ID} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("the daily leaderboard", () => {
  it("lists place, logo, username (never a team name), finish, record and points, with the close time", async () => {
    apiMock.getDailyBoard.mockResolvedValue(dailyBoard());
    render(<SimDailyLeaderboard />);
    const rows = await screen.findAllByTestId("daily-row");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent("1. @pike_owl");
    expect(rows[0]).not.toHaveTextContent("Pike Street Owls");
    expect(screen.queryByTestId("daily-pick-username")).toBeNull();
    expect(rows[0]).toHaveTextContent("Champion · 14-3");
    expect(rows[0]).toHaveTextContent("2,268.5");
    expect(rows[2]).toHaveTextContent("You · ");
    expect(screen.getByTestId("daily-board-note")).toHaveTextContent(/Ranking closes .* at /);
    expect(screen.getByTestId("daily-board-note")).toHaveTextContent("this board can still change until it closes");
    expect(apiMock.getDailyBoard).toHaveBeenCalledWith("today", 1);
  });

  it("puts your own place first when you are not on the first page", async () => {
    apiMock.getDailyBoard.mockResolvedValue(dailyBoardPageOne);
    render(<SimDailyLeaderboard />);
    await screen.findAllByTestId("daily-row");
    const rows = screen.getAllByTestId("daily-row");
    expect(rows[0]).toHaveTextContent("31. @northwolf_31");
    expect(screen.getByText("Your place")).toBeInTheDocument();
    expect(rows).toHaveLength(26);
  });

  it("offers you a username when your row has none, and reads the board again once it is saved", async () => {
    const mine = dailyBoard().rows!.map((r) => (r.is_you ? { ...r, username: undefined } : r));
    apiMock.getDailyBoard.mockResolvedValueOnce(dailyBoard({ rows: mine, you: mine[2] })).mockResolvedValue(dailyBoard());
    render(<SimDailyLeaderboard />);
    expect((await screen.findAllByTestId("daily-row"))[2]).toHaveTextContent("Player");
    fireEvent.click(screen.getByRole("button", { name: "Pick a username" }));
    await waitFor(() => expect(screen.queryByTestId("daily-pick-username")).toBeNull());
    expect(gate).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("daily-row")[2]).toHaveTextContent("3. @lakeside31");
  });

  it("shows more without doubling anyone", async () => {
    apiMock.getDailyBoard.mockResolvedValueOnce(dailyBoardPageOne).mockResolvedValueOnce(dailyBoardPageTwo);
    render(<SimDailyLeaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getAllByTestId("daily-row")).toHaveLength(41));
    expect(apiMock.getDailyBoard).toHaveBeenLastCalledWith("today", 2);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("keeps the rows and says Try again when more fails", async () => {
    apiMock.getDailyBoard.mockResolvedValueOnce(dailyBoardPageOne).mockRejectedValueOnce(Object.assign(new Error("boom"), { status: 500 }));
    render(<SimDailyLeaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getAllByTestId("daily-row").length).toBeGreaterThan(20);
  });

  it("switches to Yesterday and starts over", async () => {
    apiMock.getDailyBoard.mockImplementation(async (which: string) => (which === "yesterday" ? dailyBoardYesterday : dailyBoard()));
    render(<SimDailyLeaderboard />);
    await screen.findAllByTestId("daily-row");
    fireEvent.click(screen.getByRole("tab", { name: "Yesterday" }));
    await waitFor(() => expect(screen.getAllByTestId("daily-row")).toHaveLength(2));
    expect(apiMock.getDailyBoard).toHaveBeenLastCalledWith("yesterday", 1);
    expect(screen.getByText("2. Player")).toBeInTheDocument();
  });

  it("opens the public profile of a row with a public id, and not a row without one", async () => {
    apiMock.getDailyBoard.mockResolvedValue(dailyBoardYesterday);
    render(<SimDailyLeaderboard />);
    const rows = await screen.findAllByTestId("daily-row");
    fireEvent.click(rows[0]);
    expect(push).toHaveBeenCalledWith("/sim-daily/profile/pub-1");
    push.mockClear();
    fireEvent.click(rows[1]);
    expect(push).not.toHaveBeenCalled();
  });

  it("says so when nobody has finished, with the close time", async () => {
    apiMock.getDailyBoard.mockResolvedValue(dailyBoardEmpty);
    render(<SimDailyLeaderboard />);
    expect(await screen.findByText("No finished seasons yet")).toBeInTheDocument();
    expect(screen.getByTestId("daily-board-note")).toHaveTextContent(/Ranking closes/);
  });

  it("shows Try again on a failure and the not-open page on a 404", async () => {
    apiMock.getDailyBoard.mockRejectedValueOnce(Object.assign(new Error("boom"), { status: 500 }));
    const a = render(<SimDailyLeaderboard />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    a.unmount();
    apiMock.getDailyBoard.mockRejectedValue(off());
    render(<SimDailyLeaderboard />);
    expect(await screen.findByText("The Daily Season is not open yet")).toBeInTheDocument();
  });
});
