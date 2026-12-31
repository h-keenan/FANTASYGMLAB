import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const select = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ select: (...a: unknown[]) => select(...a) }) } }));

import { resetAccountCaches } from "./accountCaches";
import { resetSavedLeaguesCache } from "./savedLeaguesShare";
import { useSavedLeagues } from "./useSavedLeagues";

describe("useSavedLeagues", () => {
  beforeEach(() => {
    resetSavedLeaguesCache();
    select.mockReset().mockResolvedValue({ data: [{ league_id: "L1", league_name: "One" }], error: null });
  });

  it("two headers mounting together send one request, each with its own rows", async () => {
    const a = renderHook(() => useSavedLeagues(true));
    const b = renderHook(() => useSavedLeagues(true));
    await waitFor(() => expect(a.result.current.status).toBe("ready"));
    await waitFor(() => expect(b.result.current.status).toBe("ready"));
    expect(select).toHaveBeenCalledTimes(1);
    expect(a.result.current.rows).toEqual([{ league_id: "L1", league_name: "One" }]);
    expect(a.result.current.rows).not.toBe(b.result.current.rows);
  });

  it("reload always goes to the network, and a failed read is not pinned", async () => {
    select.mockResolvedValueOnce({ data: null, error: new Error("down") });
    const a = renderHook(() => useSavedLeagues(true));
    await waitFor(() => expect(a.result.current.status).toBe("error"));
    act(() => a.result.current.reload());
    await waitFor(() => expect(a.result.current.status).toBe("ready"));
    expect(select).toHaveBeenCalledTimes(2);
    act(() => a.result.current.reload());
    await waitFor(() => expect(select).toHaveBeenCalledTimes(3));
  });
});

describe("useSavedLeagues across accounts", () => {
  it("a read for the account that left is dropped and the new account reads its own rows", async () => {
    resetSavedLeaguesCache();
    let answer: (v: unknown) => void = () => undefined;
    select.mockReset().mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const a = renderHook(() => useSavedLeagues(true));
    await waitFor(() => expect(select).toHaveBeenCalledTimes(1));
    select.mockResolvedValue({ data: [{ league_id: "L2", league_name: "Second" }], error: null });
    act(() => resetAccountCaches());
    await act(async () => { answer({ data: [{ league_id: "L1", league_name: "First" }], error: null }); });
    await waitFor(() => expect(a.result.current.rows).toEqual([{ league_id: "L2", league_name: "Second" }]));
    expect(select).toHaveBeenCalledTimes(2);
  });
});
