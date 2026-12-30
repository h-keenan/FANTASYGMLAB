import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveDraftRoom } from "./LiveDraftRoom";

const getLiveDraftState = vi.fn();
vi.mock("@/lib/api", () => ({ api: { getLiveDraftState: (...args: unknown[]) => getLiveDraftState(...args) } }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn() }));
vi.mock("@/components/LiveDraftContent", () => ({
  LiveDraftContent: (props: { selectedDraftId: string; state: { picks_made: number; id: string } | null; stateError: string | null; onSelectDraft: (id: string) => void; onRefresh: () => void }) => (
    <div>
      <span data-testid="draft">{props.selectedDraftId}</span>
      <span data-testid="board">{props.state ? `${props.state.id}:${props.state.picks_made}` : "none"}</span>
      <span data-testid="error">{props.stateError ?? ""}</span>
      <button onClick={() => props.onSelectDraft("d2")}>switch</button>
      <button onClick={props.onRefresh}>refresh</button>
    </div>
  ),
}));

const discovery = { drafts: [{ draft_id: "d1", status: "drafting" }, { draft_id: "d2", status: "drafting" }], active_draft_id: "d1", is_premium: true } as never;
const board = (id: string, picks: number, status = "drafting") => ({ is_premium: true, id, picks_made: picks, status, rankings: [], team_rankings: [] });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("LiveDraftRoom polling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getLiveDraftState.mockReset();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });
  afterEach(() => vi.useRealTimers());

  it("drops an old draft's answer after switching drafts", async () => {
    const first = deferred<unknown>();
    getLiveDraftState.mockImplementationOnce(() => first.promise).mockImplementation((_l: string, draftId: string) => Promise.resolve(board(draftId, 7)));
    render(<LiveDraftRoom leagueId="L" leagueName="N" discovery={discovery} lens="Dynasty" />);
    await act(async () => screen.getByText("switch").click());
    await flush();
    expect(screen.getByTestId("board").textContent).toBe("d2:7");
    await act(async () => first.resolve(board("d1", 99)));
    expect(screen.getByTestId("board").textContent).toBe("d2:7");
  });

  it("never overlaps reads and pauses while the tab is hidden", async () => {
    const pending = deferred<unknown>();
    getLiveDraftState.mockImplementation(() => pending.promise);
    render(<LiveDraftRoom leagueId="L" leagueName="N" discovery={discovery} lens="Dynasty" />);
    await act(async () => vi.advanceTimersByTime(36_000));
    expect(getLiveDraftState).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve(board("d1", 1)));
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    await act(async () => vi.advanceTimersByTime(36_000));
    expect(getLiveDraftState).toHaveBeenCalledTimes(1);
  });

  it("keeps the board and says the refresh failed in plain words when a poll fails", async () => {
    getLiveDraftState.mockResolvedValueOnce(board("d1", 3)).mockRejectedValue(new Error("Failed to fetch"));
    render(<LiveDraftRoom leagueId="L" leagueName="N" discovery={discovery} lens="Dynasty" />);
    await flush();
    expect(screen.getByTestId("board").textContent).toBe("d1:3");
    await act(async () => vi.advanceTimersByTime(12_000));
    await flush();
    expect(screen.getByTestId("board").textContent).toBe("d1:3");
    expect(screen.getByTestId("error").textContent).toMatch(/Couldn't refresh the draft board/);
    expect(screen.getByTestId("error").textContent).not.toMatch(/fetch/i);
  });

  it("clears the failed-refresh note on the next good read and never blanks the board in between", async () => {
    getLiveDraftState.mockResolvedValueOnce(board("d1", 3)).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(board("d1", 4));
    render(<LiveDraftRoom leagueId="L" leagueName="N" discovery={discovery} lens="Dynasty" />);
    await flush();
    await act(async () => vi.advanceTimersByTime(12_000));
    await flush();
    expect(screen.getByTestId("error").textContent).toMatch(/Couldn't refresh the draft board/);
    expect(screen.getByTestId("board").textContent).toBe("d1:3");
    await act(async () => vi.advanceTimersByTime(12_000));
    await flush();
    expect(screen.getByTestId("error").textContent).toBe("");
    expect(screen.getByTestId("board").textContent).toBe("d1:4");
  });
});
