import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GAUNTLET_NOW,
  POOL_LEAGUE_ID,
  gauntletEnterClosed,
  gauntletEntered,
  gauntletFinished,
  gauntletFinishedNoPlay,
  gauntletFinishedOut,
  gauntletKnockout,
  gauntletKnockoutOut,
  gauntletLeaveBusy,
  gauntletLeft,
  gauntletLeftAfter,
  gauntletLeftBefore,
  gauntletNone,
  gauntletPoolStage,
  gauntletPoolStageMixed,
  gauntletPoolStageWatching,
  gauntletPutOff,
  gauntletResults,
  gauntletResultsEmpty,
  gauntletSignup,
  gauntletSignupEntered,
  gauntletSignupShort,
  gauntletTablesMissing,
  gauntletWaitingDraw,
  gauntletWaitingPools,
  nightBoardProvisional,
  poolHomeRegular,
} from "@/lib/simGauntletFixtures";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const apiMock = vi.hoisted(() => ({
  getGauntlet: vi.fn(),
  enterGauntlet: vi.fn(),
  leaveGauntlet: vi.fn(),
  getGauntletNight: vi.fn(),
  getGauntletResults: vi.fn(),
  getLeagueHome: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimGauntletCard, SimGauntletPage } from "./SimGauntlet";

const off = () => Object.assign(new Error("Not found"), { status: 404 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(GAUNTLET_NOW);
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getGauntletResults.mockResolvedValue(gauntletResultsEmpty);
  apiMock.getLeagueHome.mockResolvedValue(poolHomeRegular);
  apiMock.getGauntletNight.mockResolvedValue(nightBoardProvisional);
});
afterEach(() => vi.useRealTimers());

const page = async (res: unknown) => {
  apiMock.getGauntlet.mockResolvedValue(res);
  render(<SimGauntletPage />);
  await screen.findByRole("heading", { name: "The Gauntlet", level: 1 });
};
const main = (name: string) => screen.getByRole("link", { name });

describe("the Gauntlet card", () => {
  it("draws nothing on a 404 and nothing when its tables are missing", async () => {
    apiMock.getGauntlet.mockRejectedValue(off());
    const { container, unmount } = render(<SimGauntletCard />);
    await waitFor(() => expect(apiMock.getGauntlet).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
    unmount();
    apiMock.getGauntlet.mockResolvedValue(gauntletTablesMissing);
    const again = render(<SimGauntletCard />);
    await act(async () => {});
    expect(again.container).toBeEmptyDOMElement();
  });

  it("an empty answer is a failed read with Try again, never an empty card or a hidden one", async () => {
    apiMock.getGauntlet.mockResolvedValue({});
    render(<SimGauntletCard />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByTestId("gauntlet-card")).toBeNull();
    apiMock.getGauntlet.mockResolvedValue(gauntletPoolStage);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("gauntlet-card")).toBeInTheDocument();
  });

  it("a failed read says so", async () => {
    apiMock.getGauntlet.mockRejectedValue({ status: 500, message: "Request failed" });
    render(<SimGauntletCard />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  const placeholder = () => document.querySelector(".glass-surface[aria-hidden='true']");

  it("holds no loading place for a feature that is switched off, so the page does not jump", async () => {
    apiMock.getGauntlet.mockRejectedValue({ status: 404 });
    const first = render(<SimGauntletCard />);
    await waitFor(() => expect(apiMock.getGauntlet).toHaveBeenCalled());
    await act(async () => {});
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    apiMock.getGauntlet.mockReturnValue(new Promise(() => {}));
    const again = render(<SimGauntletCard />);
    expect(again.container).toBeEmptyDOMElement();
  });

  it("holds its place while it loads once the feature has answered", async () => {
    apiMock.getGauntlet.mockResolvedValue(gauntletPoolStage);
    const first = render(<SimGauntletCard />);
    expect(await screen.findByTestId("gauntlet-card")).toBeInTheDocument();
    first.unmount();
    apiMock.getGauntlet.mockReturnValue(new Promise(() => {}));
    render(<SimGauntletCard />);
    expect(screen.queryByTestId("gauntlet-card")).toBeNull();
    expect(placeholder()).not.toBeNull();
  });

  it.each([
    [gauntletNone, "none", "See details"],
    [gauntletSignup, "signup", "Enter The Gauntlet"],
    [gauntletSignupEntered, "signup", "View your entry"],
    [gauntletWaitingPools, "waiting", "Open your pool"],
    [gauntletPoolStage, "pool_stage", "Open your pool"],
    [gauntletKnockout, "knockout", "See tonight"],
    [gauntletKnockoutOut, "knockout", "Follow along"],
    [gauntletFinished, "finished", "See your finish"],
    [gauntletPutOff, "put_off", "See details"],
  ])("%#: stage %s has one button and it opens the page", async (res, stage, label) => {
    apiMock.getGauntlet.mockResolvedValue(res);
    render(<SimGauntletCard />);
    const card = await screen.findByTestId("gauntlet-card");
    expect(card).toHaveAttribute("data-stage", stage);
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(card).getByRole("button", { name: label }));
    expect(push).toHaveBeenCalledWith("/sim-gauntlet");
  });

  it("the picture's headline, and AI GMs make it teams", async () => {
    apiMock.getGauntlet.mockResolvedValue(gauntletPoolStage);
    const first = render(<SimGauntletCard />);
    expect(await screen.findByTestId("gauntlet-headline")).toHaveTextContent("1,000 entered, 200 go on");
    expect(screen.getByTestId("gauntlet-tag")).toHaveTextContent("Free");
    first.unmount();
    apiMock.getGauntlet.mockResolvedValue(gauntletPoolStageMixed);
    render(<SimGauntletCard />);
    expect(await screen.findByTestId("gauntlet-headline")).toHaveTextContent("1,000 teams, 200 go on");
  });

  it("sign-up says when it closes in the reader's zone", async () => {
    apiMock.getGauntlet.mockResolvedValue(gauntletSignup);
    render(<SimGauntletCard />);
    expect(await screen.findByText(/Sign-up closes .* at \d{1,2}:00 [AP]M/)).toBeInTheDocument();
  });
});

describe("the Gauntlet page: none, put off and failures", () => {
  it("none: opens soon, no button", async () => {
    await page(gauntletNone);
    expect(screen.getByText("The Gauntlet opens soon")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("put off: plain and friendly, with the numbers, and one quiet way back", async () => {
    await page(gauntletPutOff);
    const box = screen.getByTestId("gauntlet-put-off");
    expect(box).toHaveTextContent("Put off this season");
    expect(box).toHaveTextContent("Only 12 people entered and 20 are needed");
    expect(box).toHaveTextContent("nothing was lost");
    expect(within(box).getByRole("link", { name: "Ranked leagues" })).toHaveAttribute("href", "/sim-leagues");
    expect(screen.queryByTestId("gauntlet-leave")).toBeNull();
  });

  it("a 404 shows the not open page and nothing else", async () => {
    apiMock.getGauntlet.mockRejectedValue(off());
    render(<SimGauntletPage />);
    expect(await screen.findByText("The Gauntlet is not open yet")).toBeInTheDocument();
  });

  it("an empty answer is an error with Try again, never an empty page", async () => {
    apiMock.getGauntlet.mockResolvedValue({});
    render(<SimGauntletPage />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("The Gauntlet opens soon")).toBeNull();
  });

  it("a failed re-read keeps the page and says so", async () => {
    await page(gauntletPoolStage);
    apiMock.getGauntlet.mockRejectedValue({ status: 500, message: "Request failed" });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByText(/Could not load The Gauntlet/)).toBeInTheDocument();
    expect(screen.getByTestId("gauntlet-header")).toBeInTheDocument();
  });

  it("uses the wide two column layout the siblings use", async () => {
    await page(gauntletPoolStage);
    expect(document.querySelector(".desk")).not.toBeNull();
  });
});

describe("sign-up", () => {
  it("not entered: people entered, the field with AI GMs apart, when it closes and starts, the ladder, and one main button", async () => {
    await page(gauntletSignup);
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("412 people entered");
    expect(screen.getByTestId("gauntlet-field")).toHaveTextContent("About 420 teams: 412 people, 8 AI GMs");
    expect(screen.getByTestId("gauntlet-signup")).toHaveTextContent(/Sign-up closes .* at /);
    expect(screen.getByTestId("gauntlet-signup")).toHaveTextContent(/Pools start .* at /);
    expect(within(screen.getByTestId("gauntlet-ladder")).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Enter The Gauntlet" })).toBeInTheDocument();
  });

  it("enters with the typed team name and reads again", async () => {
    await page(gauntletSignup);
    apiMock.enterGauntlet.mockResolvedValue(gauntletEntered);
    apiMock.getGauntlet.mockResolvedValue(gauntletSignupEntered);
    fireEvent.change(screen.getByPlaceholderText("Your Team"), { target: { value: "Pike Street Owls" } });
    fireEvent.click(screen.getByRole("button", { name: "Enter The Gauntlet" }));
    await waitFor(() => expect(apiMock.enterGauntlet).toHaveBeenCalledWith("Pike Street Owls"));
    expect(await screen.findByText("You are in as Pike Street Owls.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enter The Gauntlet" })).toBeNull();
  });

  it("a double tap enters once", async () => {
    await page(gauntletSignup);
    apiMock.enterGauntlet.mockReturnValue(new Promise(() => {}));
    const button = screen.getByRole("button", { name: "Enter The Gauntlet" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(apiMock.enterGauntlet).toHaveBeenCalledTimes(1);
  });

  it("closed sign-up shows the plain message and reads the stage again", async () => {
    await page(gauntletSignup);
    apiMock.enterGauntlet.mockResolvedValue(gauntletEnterClosed);
    apiMock.getGauntlet.mockResolvedValue(gauntletWaitingDraw);
    fireEvent.click(screen.getByRole("button", { name: "Enter The Gauntlet" }));
    await waitFor(() => expect(apiMock.getGauntlet).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("gauntlet-waiting")).toBeInTheDocument();
  });

  it("a name that is not allowed shows the server's words", async () => {
    await page(gauntletSignup);
    apiMock.enterGauntlet.mockRejectedValue(Object.assign(new Error("That team name is not allowed."), { status: 422 }));
    fireEvent.click(screen.getByRole("button", { name: "Enter The Gauntlet" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That team name is not allowed.");
  });

  it("entered: you are in, no enter form, and leaving says the entry is removed", async () => {
    await page(gauntletSignupEntered);
    expect(screen.getByTestId("gauntlet-you")).toHaveTextContent("You are in as Pike Street Owls.");
    expect(screen.queryByRole("button", { name: "Enter The Gauntlet" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Your entry is removed");
    apiMock.leaveGauntlet.mockResolvedValue(gauntletLeftBefore);
    apiMock.getGauntlet.mockResolvedValue(gauntletSignup);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    });
    expect(apiMock.leaveGauntlet).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Enter The Gauntlet" })).toBeInTheDocument();
  });

  it("under the minimum: how many more are needed, and no ladder yet", async () => {
    await page(gauntletSignupShort);
    expect(screen.getByTestId("gauntlet-signup")).toHaveTextContent("20 people are needed to start. 8 more to go.");
    expect(screen.queryByTestId("gauntlet-ladder")).toBeNull();
  });
});

describe("waiting for the draw or the start", () => {
  it("waiting for the draw: you will see your pool, no pool button, leaving removes the entry", async () => {
    await page(gauntletWaitingDraw);
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("Waiting for the draw");
    expect(screen.getByTestId("gauntlet-waiting")).toHaveAttribute("data-kind", "draw");
    expect(screen.queryByRole("link", { name: "Open your pool" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Your entry is removed");
  });

  it("pools set: your pool, the first night in your time, one main button, leaving hands the seat to an AI GM", async () => {
    await page(gauntletWaitingPools);
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("The pools are set");
    expect(screen.getByTestId("gauntlet-pool-tag")).toHaveTextContent("Pool 12");
    expect(screen.getByTestId("gauntlet-waiting")).toHaveTextContent(/First night .* at /);
    expect(main("Open your pool")).toHaveAttribute("href", `/sim-leagues/${POOL_LEAGUE_ID}`);
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("An AI GM takes your seat");
  });
});

describe("the pool stage (the picture)", () => {
  it("day 10 of 14, Free, 1,000 entered 200 go on, Pool 37, the ladder and the rule", async () => {
    await page(gauntletPoolStage);
    expect(screen.getByTestId("gauntlet-eyebrow")).toHaveTextContent("Day 10 of 14 · Free");
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("1,000 entered, 200 go on");
    expect(screen.getByTestId("gauntlet-pool-tag")).toHaveTextContent("Pool 37");
    const pills = within(screen.getByTestId("gauntlet-ladder")).getAllByRole("listitem");
    expect(pills.map((p) => p.textContent)).toEqual(["1,000Pools", "200Night 1", "50Night 2", "10Night 3", "1Champion"]);
    expect(pills[0]).toHaveAttribute("data-status", "current");
    expect(screen.getByText("Top 2 of each pool go on. Then 3 knockout nights.")).toBeInTheDocument();
  });

  it("AI GMs are counted apart from people", async () => {
    await page(gauntletPoolStageMixed);
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("1,000 teams, 200 go on");
    expect(screen.getByTestId("gauntlet-field")).toHaveTextContent("1,000 teams: 640 people, 360 AI GMs");
  });

  it("the pool table: ten teams with crests, the Top 2 advance line after row 2, your row marked", async () => {
    await page(gauntletPoolStage);
    const table = await screen.findByTestId("gauntlet-pool-table");
    expect(apiMock.getLeagueHome).toHaveBeenCalledWith(POOL_LEAGUE_ID);
    expect(table).toHaveTextContent("Pool 37 standings");
    expect(within(table).getByText("1. Pike Street Owls")).toBeInTheDocument();
    expect(within(table).getByText("10. Mossy Creek Herons")).toBeInTheDocument();
    expect(within(table).getByRole("separator")).toHaveAccessibleName("Top 2 advance");
    expect(within(table).getByTestId("you-row")).toHaveTextContent("2. Lakeside Lumberjacks");
    expect(within(table).getByText("8-2")).toBeInTheDocument();
  });

  it("one main button, Review lineup, to the pool's lineup page; the pool page is one quiet link", async () => {
    await page(gauntletPoolStage);
    await screen.findByTestId("gauntlet-pool-table");
    expect(main("Review lineup")).toHaveAttribute("href", `/sim-leagues/${POOL_LEAGUE_ID}/lineup`);
    expect(main("Open your pool")).toHaveAttribute("href", `/sim-leagues/${POOL_LEAGUE_ID}`);
  });

  it("promises no badge or card style", async () => {
    await page(gauntletPoolStage);
    await screen.findByTestId("gauntlet-pool-table");
    expect(document.body.textContent).not.toMatch(/\bbadges?\b|card style/i);
  });

  it("a failed pool table read says so with Try again and keeps the rest of the page", async () => {
    apiMock.getLeagueHome.mockRejectedValue({ status: 500, message: "Request failed" });
    await page(gauntletPoolStage);
    expect(await screen.findByText(/Could not load your pool/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByTestId("gauntlet-pool-table")).toBeNull();
    expect(screen.getByTestId("gauntlet-header")).toBeInTheDocument();
  });

  it("an empty pool answer is a failed read too", async () => {
    apiMock.getLeagueHome.mockResolvedValue({});
    await page(gauntletPoolStage);
    expect(await screen.findByText(/Could not load your pool/)).toBeInTheDocument();
  });

  it("leaving is here: the confirm says an AI GM takes the seat, and confirming leaves", async () => {
    await page(gauntletPoolStage);
    await screen.findByTestId("gauntlet-pool-table");
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    const ask = screen.getByRole("dialog");
    expect(ask).toHaveTextContent("An AI GM takes your seat and plays your team from the next night");
    expect(ask).toHaveTextContent("You will not get a finish");
    expect(apiMock.leaveGauntlet).not.toHaveBeenCalled();
    apiMock.leaveGauntlet.mockResolvedValue(gauntletLeftAfter);
    apiMock.getGauntlet.mockResolvedValue(gauntletLeft);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    });
    expect(apiMock.leaveGauntlet).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("gauntlet-you")).toHaveTextContent("You left. An AI GM runs your team.");
    expect(screen.queryByRole("button", { name: "Leave The Gauntlet" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Review lineup" })).toBeNull();
  });

  it("Keep leaves nothing changed", async () => {
    await page(gauntletPoolStage);
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(apiMock.leaveGauntlet).not.toHaveBeenCalled();
  });

  it("a leave that fails shows the server's plain words and keeps the seat", async () => {
    await page(gauntletPoolStage);
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    apiMock.leaveGauntlet.mockResolvedValue(gauntletLeaveBusy);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    });
    expect((await screen.findAllByText("The Gauntlet is about to start. Try again in a minute.")).length).toBeGreaterThan(0);
    expect(apiMock.getGauntlet).toHaveBeenCalledTimes(1);
  });

  it("watching (not entered): no pool, no lineup button, no leave", async () => {
    await page(gauntletPoolStageWatching);
    expect(screen.getByTestId("gauntlet-you")).toHaveTextContent("You are not in a pool.");
    expect(screen.queryByTestId("gauntlet-pool-table")).toBeNull();
    expect(screen.queryByRole("link", { name: "Review lineup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Leave The Gauntlet" })).toBeNull();
    expect(apiMock.getLeagueHome).not.toHaveBeenCalled();
  });
});

describe("knockout", () => {
  it("tonight: your place against the cut line, the last cut, who is still in, and one main button", async () => {
    await page(gauntletKnockout);
    await waitFor(() => expect(apiMock.getGauntletNight).toHaveBeenCalledWith(2, 1, 1));
    expect(screen.getByTestId("gauntlet-eyebrow")).toHaveTextContent("Knockout night 2 · Free");
    expect(screen.getByTestId("gauntlet-headline")).toHaveTextContent("50 teams, 10 go on");
    expect(screen.getByTestId("gauntlet-field")).toHaveTextContent("50 teams still in: 41 people, 9 AI GMs");
    expect(await screen.findByTestId("gauntlet-place")).toHaveTextContent("You are 7th of 50. The top 10 go on. You are inside the line.");
    expect(screen.getByTestId("gauntlet-cut")).toHaveTextContent("Top 10 go on");
    expect(screen.getByTestId("gauntlet-knockout")).toHaveTextContent("Night 1 cut: 200 teams became 50");
    expect(screen.getByTestId("gauntlet-knockout")).toHaveTextContent("You finished 2nd in Pool 37 and went on.");
    expect(main("Review lineup")).toHaveAttribute("href", `/sim-leagues/${POOL_LEAGUE_ID}/lineup`);
    expect(main("See the night board")).toHaveAttribute("href", "/sim-gauntlet/night/2");
  });

  it("a failed board read says so and the page stays", async () => {
    apiMock.getGauntletNight.mockRejectedValue({ status: 500, message: "Request failed" });
    await page(gauntletKnockout);
    expect(await screen.findByText(/Could not load the night board/)).toBeInTheDocument();
    expect(main("Review lineup")).toBeInTheDocument();
  });

  it("you are out: your finish, no lineup button, no leave, the board is still one tap away", async () => {
    await page(gauntletKnockoutOut);
    expect(await screen.findByTestId("gauntlet-finish")).toHaveTextContent("Out on knockout night 1");
    expect(screen.getByTestId("gauntlet-finish")).toHaveTextContent("88th of 200");
    expect(screen.queryByRole("link", { name: "Review lineup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Leave The Gauntlet" })).toBeNull();
    expect(main("See the night board")).toBeInTheDocument();
  });

  it("leaving here also says an AI GM takes the seat", async () => {
    await page(gauntletKnockout);
    fireEvent.click(screen.getByRole("button", { name: "Leave The Gauntlet" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("An AI GM takes your seat");
  });
});

describe("finished", () => {
  it("your finish and the champion (you)", async () => {
    apiMock.getGauntletResults.mockResolvedValue(gauntletResults);
    await page(gauntletFinished);
    expect(screen.getByTestId("gauntlet-finish")).toHaveTextContent("You won The Gauntlet");
    expect(screen.getByTestId("gauntlet-finish")).toHaveTextContent("1st of 10");
    expect(screen.getByTestId("gauntlet-champion")).toHaveTextContent("Champion: Lakeside Lumberjacks (you)");
    expect(screen.queryByRole("button")).toBeNull();
    // this season is shown above, so the past list leaves it out
    const rows = await screen.findAllByTestId("gauntlet-past-row");
    expect(rows).toHaveLength(2);
  });

  it("someone else won and you went out in the final", async () => {
    await page(gauntletFinishedOut);
    expect(screen.getByTestId("gauntlet-finish")).toHaveTextContent("Final 10");
    expect(screen.getByTestId("gauntlet-champion")).toHaveTextContent("Champion: Harbor Foxes");
    expect(screen.getByTestId("gauntlet-champion")).not.toHaveTextContent("(you)");
  });

  it("you did not play", async () => {
    await page(gauntletFinishedNoPlay);
    expect(screen.getByTestId("gauntlet-finished")).toHaveTextContent("You did not play this one.");
  });
});

describe("past Gauntlets", () => {
  it("lists each with its date, field, champion and your finish; an AI GM champion says so", async () => {
    apiMock.getGauntletResults.mockResolvedValue(gauntletResults);
    await page(gauntletNone);
    await act(async () => {});
    expect(screen.queryByTestId("gauntlet-past")).not.toBeNull();
    const rows = await screen.findAllByTestId("gauntlet-past-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Final 10, 3rd of 10");
    expect(rows[0]).toHaveTextContent("1,000 teams: 640 people, 360 AI GMs");
    expect(rows[0]).toHaveTextContent("Champion: Harbor Foxes");
    expect(rows[1]).toHaveTextContent("You won The Gauntlet, 1st of 10");
    expect(rows[1]).toHaveTextContent("(you)");
    expect(rows[2]).toHaveTextContent("You did not play");
    expect(rows[2]).toHaveTextContent("Champion: P9 T5 (AI GM)");
  });

  it("none yet says so plainly", async () => {
    await page(gauntletSignup);
    expect(await screen.findByTestId("gauntlet-past-empty")).toHaveTextContent("No past Gauntlets yet.");
  });

  it("a failed read shows Try again, not 'none yet'", async () => {
    apiMock.getGauntletResults.mockRejectedValue({ status: 500, message: "Request failed" });
    await page(gauntletSignup);
    expect(await screen.findByText(/Could not load past Gauntlets/)).toBeInTheDocument();
    expect(screen.queryByTestId("gauntlet-past-empty")).toBeNull();
  });

  it("an empty answer is a failed read", async () => {
    apiMock.getGauntletResults.mockResolvedValue({});
    await page(gauntletSignup);
    expect(await screen.findByText(/Could not load past Gauntlets/)).toBeInTheDocument();
  });
});
