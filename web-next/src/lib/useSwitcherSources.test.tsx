import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ leagues: vi.fn(), games: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { listMyLeagues: calls.leagues, listSimGames: calls.games } }));

import { resetAccountCaches } from "./accountCaches";
import { homeOffers, publishHomeOffers } from "./simSignals";
import { resetSwitcherSources, useSwitcherSources } from "./useSwitcherSources";

const aLeague = { id: "L1", name: "First account league", status: "playing", is_member: true, kind: "friends" };

describe("the switcher's Sim lists belong to one account", () => {
  beforeEach(() => {
    resetSwitcherSources();
    calls.leagues.mockReset().mockResolvedValue({ ok: true, leagues: [aLeague] });
    calls.games.mockReset().mockResolvedValue({ ok: true, games: [] });
  });

  it("a second account starts empty and reads for itself, not from the first one's 30 second cache", async () => {
    const first = renderHook(() => useSwitcherSources(true));
    await waitFor(() => expect(first.result.current.sources.leagues.status).toBe("on"));
    first.unmount();
    publishHomeOffers({ L1: 2 });

    act(() => resetAccountCaches()); // signed out, someone else signs in
    expect(homeOffers()).toEqual({});
    calls.leagues.mockImplementation(() => new Promise(() => undefined));
    const second = renderHook(() => useSwitcherSources(true));
    expect(second.result.current.sources.leagues.status).toBe("pending");
    await waitFor(() => expect(calls.leagues).toHaveBeenCalledTimes(2));
  });

  it("a read still on its way for the old account cannot land after the switch", async () => {
    let answer: (v: unknown) => void = () => undefined;
    calls.leagues.mockImplementation(() => new Promise((r) => { answer = r; }));
    const view = renderHook(() => useSwitcherSources(true));
    await waitFor(() => expect(calls.leagues).toHaveBeenCalledTimes(1));
    calls.leagues.mockImplementation(() => new Promise(() => undefined));
    act(() => resetAccountCaches());
    await act(async () => { answer({ ok: true, leagues: [aLeague] }); });
    expect(view.result.current.sources.leagues.status).toBe("pending");
  });
});
