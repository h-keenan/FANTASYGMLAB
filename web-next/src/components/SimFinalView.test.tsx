import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SimFinalView } from "./SimGameRecap";
import { api } from "@/lib/api";
import type { SimCtx } from "./SimGameParts";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getSimGameResult: vi.fn() } };
});

const ctx = { gameId: "g1", game: { settings: { regular_weeks: 14 } } } as unknown as SimCtx;
const row = (team_id: string, is_you: boolean, playoff_result: string) => ({
  rank: 1, team_id, name: `Team ${team_id}`, is_you, wins: 9, losses: 5, ties: 0, pf: 1500.5, pa: 1400, playoff_result,
});

describe("SimFinalView", () => {
  it("renders the backend's real result shape (object grade summary and champion)", async () => {
    vi.mocked(api.getSimGameResult).mockResolvedValue({
      ok: true,
      result: {
        champion: { team_id: "3", name: "Team 3" },
        final_standings: [row("3", false, "champion"), row("1", true, "lost_round_2")],
        grade: { letter: "C+", score: 60, summary: { record: "9-5", finish: 2, points_rank: 4 } },
        decisions_that_mattered: [{ kind: "trade", title: "Week 3 trade", detail: "Helped." }],
      },
    } as never);
    render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("final-result")).toBeTruthy());
    expect(screen.getByText(/Champion: Team 3/)).toBeTruthy();
    expect(screen.getByText(/finished 2nd/)).toBeTruthy();
  });

  it("a shared league's final page has no Play again and goes back to the league's own results", async () => {
    vi.mocked(api.getSimGameResult).mockResolvedValue({
      ok: true,
      result: { champion: null, final_standings: [row("1", true, "missed")], grade: { letter: "B" }, decisions_that_mattered: [] },
    } as never);
    const onHub = vi.fn();
    const leagueCtx = { gameId: "league:L1", caps: { kind: "league" }, game: { settings: { regular_weeks: 14 } } } as unknown as SimCtx;
    render(<SimFinalView ctx={leagueCtx} onNewGame={() => {}} onHub={onHub} />);
    await waitFor(() => expect(screen.getByTestId("final-result")).toBeTruthy());
    expect(screen.queryByText("Play again")).toBeNull();
    expect(screen.queryByText("All games")).toBeNull();
    expect(screen.getByText(/plus playoffs with your league/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "League results" }));
    expect(onHub).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledWith("league:L1");
  });

  it("renders a missed-playoffs result with no champion, no decisions and no summary", async () => {
    vi.mocked(api.getSimGameResult).mockResolvedValue({
      ok: true,
      result: { champion: null, final_standings: [row("1", true, "missed")], grade: { letter: "D" }, decisions_that_mattered: [] },
    } as never);
    render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("final-result")).toBeTruthy());
    expect(screen.queryByText(/Champion:/)).toBeNull();
  });

  describe("while the server is only slow or busy", () => {
    const good = {
      ok: true,
      result: { champion: null, final_standings: [row("1", true, "missed")], grade: { letter: "D" }, decisions_that_mattered: [] },
    };
    const slow = () => Object.assign(new Error("The request timed out."), { status: 0 });

    afterEach(() => {
      cleanup();
      vi.useRealTimers();
      vi.mocked(api.getSimGameResult).mockReset();
    });

    it("keeps loading with one line, asks again by itself and shows the result", async () => {
      vi.useFakeTimers();
      vi.mocked(api.getSimGameResult).mockRejectedValueOnce(slow()).mockRejectedValueOnce({ status: 503, code: "server_busy" }).mockResolvedValue(good as never);
      render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(screen.getByText("Grading your season. This can take a few seconds.")).toBeTruthy();
      expect(screen.queryByText("Try again")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("Try again")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledTimes(3);
      expect(screen.getByTestId("final-result")).toBeTruthy();
    });

    it("shows the error with Try again after the last automatic ask", async () => {
      vi.useFakeTimers();
      vi.mocked(api.getSimGameResult).mockRejectedValue(slow());
      render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      for (const pause of [2000, 4000, 8000, 12000]) {
        await act(async () => { await vi.advanceTimersByTimeAsync(pause + 1); });
      }
      expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledTimes(5);
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      vi.mocked(api.getSimGameResult).mockResolvedValue(good as never);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(screen.getByTestId("final-result")).toBeTruthy();
    });

    it("shows a real refusal at once", async () => {
      vi.mocked(api.getSimGameResult).mockRejectedValue({ status: 404 });
      render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy());
      expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledTimes(1);
    });

    it("stops asking when the page is left", async () => {
      vi.useFakeTimers();
      vi.mocked(api.getSimGameResult).mockRejectedValue(slow());
      const view = render(<SimFinalView ctx={ctx} onNewGame={() => {}} onHub={() => {}} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      view.unmount();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(vi.mocked(api.getSimGameResult)).toHaveBeenCalledTimes(1);
    });
  });
});
