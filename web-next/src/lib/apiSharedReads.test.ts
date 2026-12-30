import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
vi.mock("./supabase", () => ({ supabase: { auth: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock("./analytics", () => ({ trackClientError: vi.fn(), trackFeatureUse: vi.fn() }));

import { api } from "./api";
import { clearRequestCache } from "./requestCache";

const answer = () => new Response(JSON.stringify({ ok: true, starters: [], bench: [] }), { status: 200, headers: { "Content-Type": "application/json" } });

/** A page read carries a cancel signal (useRefreshableLoad). That must never cost the copy the league tabs open from. */
describe("shared reads with a cancel signal", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    clearRequestCache();
    getSession.mockResolvedValue({ data: { session: { access_token: "tok", user: { id: "u1" } } }, error: null });
    fetchMock.mockReset().mockImplementation(() => Promise.resolve(answer()));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("a tab opened again is served from memory", async () => {
    await api.getMyTeam("l1", "Dynasty", new AbortController().signal);
    await api.getMyTeam("l1", "Dynasty", new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("leaving a page lets go of its read, and the read still fills the copy for the next visit", async () => {
    const page = new AbortController();
    const left = api.getLeagueWaivers("l1", "Dynasty", undefined, page.signal);
    const settled = left.then(() => "data", (e: Error) => e.name);
    page.abort();
    expect(await settled).toBe("AbortError");
    await api.getLeagueWaivers("l1", "Dynasty");
    await api.getLeagueWaivers("l1", "Dynasty");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a live poll nobody shares is really cancelled", async () => {
    const poll = new AbortController();
    await api.getLiveDraftState("l1", "d1", "Dynasty", poll.signal);
    await api.getLiveDraftState("l1", "d1", "Dynasty", poll.signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
