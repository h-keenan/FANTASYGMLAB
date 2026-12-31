import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
vi.mock("./supabase", () => ({ supabase: { auth: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock("./analytics", () => ({ trackClientError: vi.fn(), trackFeatureUse: vi.fn() }));

import { api } from "./api";
import { clearRequestCache } from "./requestCache";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The settings routes answer a retryable 503; an older server's 200 with ok:false is the same failure, so no caller shows a default as saved. */
describe("settings calls that did not save or load", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    clearRequestCache();
    getSession.mockResolvedValue({ data: { session: { access_token: "tok", user: { id: "u1" } } }, error: null });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const calls: Array<[string, () => Promise<unknown>]> = [
    ["getCommunityPreferences", () => api.getCommunityPreferences()],
    ["updateCommunityPreferences", () => api.updateCommunityPreferences(true)],
    ["getPushPreferences", () => api.getPushPreferences()],
    ["updatePushPreference", () => api.updatePushPreference("watch", false)],
    ["setExperienceLevel", () => api.setExperienceLevel("new_to_fantasy")],
    ["updateDevicePreferences", () => api.updateDevicePreferences({ ui_density: "compact" })],
  ];

  for (const [name, call] of calls) {
    it(`${name} rejects when a 200 body says ok:false`, async () => {
      fetchMock.mockImplementation(() => Promise.resolve(json({ ok: false, opted_out: false, categories: {}, experience_level: "new_to_fantasy" })));
      await expect(call()).rejects.toMatchObject({ status: 503 });
    });

    it(`${name} rejects on the server's retryable 503`, async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(json({ ok: false, error: "We couldn't save that. Try again in a moment." }, 503)),
      );
      await expect(call()).rejects.toMatchObject({ status: 503, message: expect.stringContaining("Try again") });
    });
  }

  it("a saved answer resolves with the server's body", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ ok: true, opted_out: true })));
    await expect(api.updateCommunityPreferences(true)).resolves.toMatchObject({ opted_out: true });
  });

  it("the Community feed answering unavailable is an error, not an empty feed", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ ok: false, reason: "unavailable", trades: [], reaction_emoji: [] })));
    await expect(api.getCommunityTrades()).rejects.toMatchObject({ status: 503 });
  });

  it("a real empty Community feed is still an empty feed", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ ok: true, trades: [], reaction_emoji: ["x"] })));
    await expect(api.getCommunityTrades()).resolves.toMatchObject({ ok: true, trades: [] });
  });
});
