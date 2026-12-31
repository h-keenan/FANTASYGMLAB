import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: "t" } } })) } } }));
vi.mock("./analytics", () => ({ trackClientError: vi.fn(), trackFeatureUse: vi.fn() }));

import { api } from "./api";
import { joinCodeFromUrl } from "./friendLeagues";
import { REAL_ANSWERS } from "./realServerAnswers";
import { lobbyCodeReady, lobbyNormalizeCode } from "./simLobby";
import { isRealCode, realJoinLink } from "./simReal";

// The code is the one the server's create answer carries (generated fixture), so the clients and the server cannot drift apart again.
const created = (REAL_ANSWERS.lobby.created as { real_league: { code: string } }).real_league;

describe("a real league opens from the code the server made", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is told apart as a real league and survives a typed or pasted clean up", () => {
    expect(isRealCode(created.code)).toBe(true);
    expect(created.code).toHaveLength(11);
    expect(lobbyNormalizeCode(created.code.toLowerCase())).toBe(created.code);
    expect(lobbyCodeReady(created.code)).toBe(true);
    expect(lobbyCodeReady(created.code.slice(0, 6))).toBe(false);
  });

  it("goes to the real routes, not the sim lobby routes", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, reason: "" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await api.getSimLobby(created.code);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain(`/v1/sim/real-leagues/${created.code}`);
  });

  it("opens from its share link", () => {
    const link = realJoinLink("https://fantasydesk.app", created.code);
    expect(joinCodeFromUrl(link)).toBe(created.code);
  });
});
