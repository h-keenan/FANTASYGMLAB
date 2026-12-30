import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  nightBoardEmpty,
  nightBoardFinal,
  nightBoardNotPlayed,
  nightBoardNotReady,
  nightBoardPageOne,
  nightBoardPageTwo,
  nightBoardProvisional,
  poolHomeComplete,
  poolHomeKnockout,
  poolHomeRegular,
} from "@/lib/simGauntletFixtures";

const apiMock = vi.hoisted(() => ({ getGauntletNight: vi.fn(), getLeagueHome: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { SimGauntletNight } from "./SimGauntletNight";
import { SimLeagueDetail } from "./SimLeaguesContent";

const off = () => Object.assign(new Error("Not found"), { status: 404 });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

describe("the knockout night board", () => {
  it("while the night is played: provisional status, your place against the line, the cut line after the last team that goes on", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardProvisional);
    render(<SimGauntletNight night={2} />);
    expect(await screen.findByRole("heading", { name: "Knockout night 2", level: 1 })).toBeInTheDocument();
    expect(apiMock.getGauntletNight).toHaveBeenCalledWith(2, 1, 25);
    const status = screen.getByTestId("gauntlet-night-status");
    expect(status).toHaveAttribute("data-final", "false");
    expect(status).toHaveTextContent("You are 7th of 50. The top 10 go on. You are inside the line.");
    expect(status).toHaveTextContent("40 of 50 teams scored so far. The order can still change.");
    const rows = screen.getAllByTestId("gauntlet-night-row");
    expect(rows).toHaveLength(25);
    const line = screen.getByRole("separator");
    expect(line).toHaveAccessibleName("Top 10 go on");
    // the line sits right after row 10
    const after = line.previousElementSibling as HTMLElement;
    expect(after).toHaveTextContent("10. ");
    expect(screen.getByTestId("you-row")).toHaveTextContent("7. Lakeside Lumberjacks");
  });

  it("an AI GM says so on its row and people carry no tag", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardProvisional);
    render(<SimGauntletNight night={2} />);
    const rows = await screen.findAllByTestId("gauntlet-night-row");
    expect(rows[3]).toHaveTextContent("AI GM · Pool 7, 1st in pool"); // rank 4: not a person
    expect(rows[0]).not.toHaveTextContent("AI GM");
    expect(rows[2]).toHaveTextContent("Pool 6, 2nd in pool");
  });

  it("final: the line score, who is in the field (people and AI GMs apart), and your place outside the line", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardFinal);
    render(<SimGauntletNight night={2} />);
    const status = await screen.findByTestId("gauntlet-night-status");
    expect(status).toHaveAttribute("data-final", "true");
    expect(status).toHaveTextContent("Top 10 go on · line 118.40");
    expect(status).toHaveTextContent("You are 14th of 50. The top 10 go on. You are 4 places outside the line.");
    expect(status).toHaveTextContent("41 people, 9 AI GMs");
    expect(status).toHaveTextContent("Final. The cut is made.");
  });

  it("your row is always findable: pinned on top while its page is not loaded, gone once the page has loaded", async () => {
    apiMock.getGauntletNight.mockResolvedValueOnce(nightBoardPageOne).mockResolvedValueOnce(nightBoardPageTwo);
    render(<SimGauntletNight night={2} />);
    expect(await screen.findByText("Your place")).toBeInTheDocument();
    expect(screen.getAllByTestId("you-row")).toHaveLength(1);
    expect(screen.getAllByTestId("gauntlet-night-row")).toHaveLength(26); // 25 plus the pinned one
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(apiMock.getGauntletNight).toHaveBeenCalledWith(2, 2, 25));
    await waitFor(() => expect(screen.queryByText("Your place")).toBeNull());
    expect(screen.getAllByTestId("gauntlet-night-row")).toHaveLength(50);
    expect(screen.getAllByTestId("you-row")).toHaveLength(1);
    // the cut line is under rank 30, which loaded with page two
    expect(screen.getByRole("separator")).toHaveAccessibleName("Top 30 go on");
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeNull(); // 50 of 60: one more page
  });

  it("a failed page keeps the rows and offers Try again", async () => {
    apiMock.getGauntletNight.mockResolvedValueOnce(nightBoardPageOne).mockRejectedValueOnce({ status: 500, message: "Request failed" });
    render(<SimGauntletNight night={2} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Could not load the night board. Try again.")).toBeInTheDocument();
    expect(screen.getAllByTestId("gauntlet-night-row").length).toBeGreaterThan(25);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("not played yet: waiting scores, never zeros", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardNotPlayed);
    render(<SimGauntletNight night={2} />);
    const rows = await screen.findAllByTestId("gauntlet-night-row");
    expect(rows[0]).toHaveTextContent("Waiting");
    expect(screen.queryByTestId("gauntlet-place")).toBeNull();
  });

  it("not ready is a status with a way back, not an error", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardNotReady);
    render(<SimGauntletNight night={3} />);
    expect(await screen.findByText("Not set yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to The Gauntlet" })).toHaveAttribute("href", "/sim-gauntlet");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("an empty answer is a failed read with Try again", async () => {
    apiMock.getGauntletNight.mockResolvedValue({});
    render(<SimGauntletNight night={1} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("No scores yet")).toBeNull();
  });

  it("a board with no rows says no scores yet", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardEmpty);
    render(<SimGauntletNight night={1} />);
    expect(await screen.findByText("No scores yet")).toBeInTheDocument();
  });

  it("a 404 shows the not open page", async () => {
    apiMock.getGauntletNight.mockRejectedValue(off());
    render(<SimGauntletNight night={1} />);
    expect(await screen.findByText("The Gauntlet is not open yet")).toBeInTheDocument();
  });

  it("uses the wide layout and one link back", async () => {
    apiMock.getGauntletNight.mockResolvedValue(nightBoardProvisional);
    render(<SimGauntletNight night={2} />);
    await screen.findAllByTestId("gauntlet-night-row");
    expect(document.querySelector(".desk")).not.toBeNull();
    expect(within(document.body).queryAllByRole("button", { name: /Show more/ })).toHaveLength(1);
  });
});

describe("a pool's own league page", () => {
  const ID = "daf3d6b8-9391-5108-84ff-749fa02fe146";

  it("pool nights: night N of 14, the Top 2 advance line, Review lineup, and leaving is sent to The Gauntlet", async () => {
    apiMock.getLeagueHome.mockResolvedValue(poolHomeRegular);
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Night 10 of 14")).toBeInTheDocument();
    expect(screen.getByText("2nd in pool, 7-3")).toBeInTheDocument();
    expect(screen.getByTestId("tonight-card")).toHaveTextContent("Tonight, night 10");
    expect(screen.getByRole("separator")).toHaveAccessibleName("Top 2 advance");
    expect(screen.getByRole("link", { name: "Review lineup" })).toHaveAttribute("href", `/sim-leagues/${ID}/lineup`);
    expect(screen.getByRole("link", { name: "The Gauntlet" })).toHaveAttribute("href", "/sim-gauntlet");
    expect(screen.getByText(/Leave from The Gauntlet page. An AI GM takes your seat./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Leave/ })).toBeNull();
  });

  it("the knockout phase: knockout night, no opponent, no playoff bracket words", async () => {
    apiMock.getLeagueHome.mockResolvedValue(poolHomeKnockout);
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Knockout night 1")).toBeInTheDocument();
    const tonight = screen.getByTestId("tonight-card");
    expect(tonight).toHaveTextContent("Tonight, knockout night 1");
    expect(tonight).toHaveTextContent("Your lineup is scored against every pool tonight.");
    expect(tonight).not.toHaveTextContent(/ vs /);
    expect(document.body.textContent).not.toMatch(/Playoffs|Season over/);
    expect(screen.getByRole("link", { name: "Review lineup" })).toBeInTheDocument();
  });

  it("a closed pool says so and goes back to The Gauntlet, without a champion line", async () => {
    apiMock.getLeagueHome.mockResolvedValue(poolHomeComplete);
    render(<SimLeagueDetail id={ID} />);
    const card = await screen.findByTestId("final-card");
    expect(card).toHaveTextContent("Pool closed");
    expect(card).not.toHaveTextContent("Champion:");
    expect(within(card).getByRole("link", { name: "The Gauntlet" })).toHaveAttribute("href", "/sim-gauntlet");
  });
});
