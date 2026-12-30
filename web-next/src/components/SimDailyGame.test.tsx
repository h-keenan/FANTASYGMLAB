import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DAILY_GAME_ID, dailyFinished } from "@/lib/simDailyFixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
const apiMock = vi.hoisted(() => ({ getDaily: vi.fn(), getSimGameResult: vi.fn(), getSimGameWrapped: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimMoreTab } from "./SimGameContent";
import { SimFinalView } from "./SimGameRecap";
import { SimRealismBanner, SimRealismModule } from "./SimRealism";
import type { SimCtx } from "./SimGameParts";
import { SimToResultBar } from "./SimToControl";
import { simRealismBanner, simRealismPending } from "@/lib/simRealism";
import type { SimGame, SimRealismInfo } from "@/lib/simGame";

const info: SimRealismInfo = {
  rules_version: 0, eligible: true,
  pending: [{ flag: "hint_v", value: 1, label: "Honest draft help", body: "Draft hints use public information only.", boundary: "now", when: "Right away" }],
  scheduled: [], in_force: {}, history: [], note: "Past results stay as they were; new rules apply going forward.",
};
const settings = { regular_weeks: 14, playoff_teams: 6, trade_deadline_week: 9, difficulty: "normal", scoring: "ppr", slots: ["QB", "RB"], roster_limit: 16, mode: "redraft" };

function ctxFor(over: Record<string, unknown>) {
  return {
    gameId: DAILY_GAME_ID,
    game: { id: DAILY_GAME_ID, status: "complete", settings, rules: info, you: null, ...over } as unknown as SimGame,
    call: async (fn: () => Promise<unknown>) => fn(),
    setGame: vi.fn(), bump: vi.fn(), notify: vi.fn(), tick: 0,
  } as unknown as SimCtx;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  apiMock.getDaily.mockResolvedValue(dailyFinished);
  apiMock.getSimGameResult.mockResolvedValue({
    ok: true,
    result: { champion: { team_id: "3", name: "Team 3" }, final_standings: [{ rank: 1, team_id: "1", name: "Mine", is_you: true, wins: 12, losses: 5, ties: 0, pf: 2214.6, pa: 2000, playoff_result: "champion" }], grade: { letter: "A" }, decisions_that_mattered: [] },
  });
});

describe("a daily game never offers what the server refuses", () => {
  it("the sim summary bar has no Undo without an undo handler, and has it with one", () => {
    const result = { weeks_played: 2, from_seq: 5 } as never;
    const a = render(<SimToResultBar result={result} onClose={() => {}} />);
    expect(screen.queryByText("Undo this sim")).toBeNull();
    a.unmount();
    render(<SimToResultBar result={result} onClose={() => {}} onUndo={async () => true} />);
    expect(screen.getByText("Undo this sim")).toBeInTheDocument();
  });

  it("the Realism update is off: no pending rules, no banner, no menu module", () => {
    const daily = { id: DAILY_GAME_ID, status: "in_season", rules: info, daily: true } as unknown as SimGame;
    const own = { ...daily, daily: undefined } as SimGame;
    expect(simRealismPending(daily)).toEqual([]);
    expect(simRealismBanner(daily, false)).toBeNull();
    expect(simRealismPending(own)).toHaveLength(1);
    const a = render(<SimRealismModule ctx={ctxFor({ status: "in_season", daily: true })} />);
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();
    const b = render(<SimRealismBanner ctx={ctxFor({ status: "in_season", daily: true })} />);
    expect(screen.queryByTestId("sim-realism-banner")).toBeNull();
    b.unmount();
    render(<SimRealismModule ctx={ctxFor({ status: "in_season" })} />);
    expect(screen.getByTestId("sim-realism-module")).toBeInTheDocument();
  });

  it("the game menu has no Reset this week and no Realism update in a daily game, and keeps them in a normal one", async () => {
    const a = render(<SimMoreTab ctx={ctxFor({ status: "in_season", daily: true })} onDeleted={() => {}} onHub={() => {}} />);
    expect(screen.queryByText("Undo lineup edits, claims, cuts and trades")).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); }); // the menu module loads lazily
    expect(screen.queryByTestId("sim-realism-module")).toBeNull();
    expect(screen.getByText("Delete game")).toBeInTheDocument();
    a.unmount();
    render(<SimMoreTab ctx={ctxFor({ status: "in_season" })} onDeleted={() => {}} onHub={() => {}} />);
    expect(screen.getByText("Undo lineup edits, claims, cuts and trades")).toBeInTheDocument();
    expect(await screen.findByTestId("sim-realism-module")).toBeInTheDocument();
  });

  it("the finished daily game has no Play again, shows the daily result and a link to the board", async () => {
    render(<SimFinalView ctx={ctxFor({ daily: true })} onNewGame={() => {}} onHub={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("final-result")).toBeTruthy());
    expect(screen.queryByText("Play again")).toBeNull();
    expect(await screen.findByTestId("daily-final")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the leaderboard" })).toHaveAttribute("href", "/sim-daily/leaderboard");
    expect(screen.getByRole("button", { name: "All games" })).toBeInTheDocument();
  });

  it("a normal finished game still says Play again and has no daily card", async () => {
    render(<SimFinalView ctx={ctxFor({})} onNewGame={() => {}} onHub={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("final-result")).toBeTruthy());
    fireEvent.click(screen.getByText("Play again"));
    expect(screen.queryByTestId("daily-final")).toBeNull();
    expect(apiMock.getDaily).not.toHaveBeenCalled();
  });
});
