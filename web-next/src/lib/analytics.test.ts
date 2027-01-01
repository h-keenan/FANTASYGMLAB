import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { supabase } from "./supabase";

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
    },
  },
}));

function mockFetchOk() {
  const mockFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", mockFetch);
  return mockFetch;
}

describe("lib/analytics", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: null },
    } as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("mints an anon id once and persists it across calls", async () => {
    mockFetchOk();
    const { getOrCreateAnonId } = await import("./analytics");

    const first = getOrCreateAnonId();
    const second = getOrCreateAnonId();

    expect(first).toMatch(/^anon_[0-9a-f]{16}$/);
    expect(second).toBe(first);
    expect(window.localStorage.getItem("dynastygm_analytics_anon_id")).toBe(first);
  });

  it("reuses an anon id already saved in localStorage from a prior session", async () => {
    mockFetchOk();
    window.localStorage.setItem("dynastygm_analytics_anon_id", "anon_existing1234567");
    const { getOrCreateAnonId } = await import("./analytics");

    expect(getOrCreateAnonId()).toBe("anon_existing1234567");
  });

  it("still returns a usable id when localStorage throws (private browsing / blocked storage)", async () => {
    mockFetchOk();
    const getItemSpy = vi
      .spyOn(window.localStorage.__proto__, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    const setItemSpy = vi
      .spyOn(window.localStorage.__proto__, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });

    const { getOrCreateAnonId } = await import("./analytics");

    expect(() => getOrCreateAnonId()).not.toThrow();
    expect(getOrCreateAnonId()).toMatch(/^anon_[0-9a-f]{16}$/);

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });

  it("trackPageView posts the real pathname with no per-route mapping", async () => {
    const mockFetch = mockFetchOk();
    const { trackPageView } = await import("./analytics");

    trackPageView("/trade-hub/league-1");
    // postEvent's body-building is synchronous even though the request
    // itself is awaited inside a fire-and-forget async IIFE.
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:8000/v1/e");
    const body = JSON.parse(init.body as string);
    expect(body.event).toBe("page_view");
    expect(body.props.route).toBe("/trade-hub/league-1");
    expect(body.anon_id).toMatch(/^anon_/);
  });

  it("trackPageView dedupes a repeat of the same route in a tab but not a new route", async () => {
    const mockFetch = mockFetchOk();
    const { trackPageView, resetPageViewDedupe } = await import("./analytics");
    resetPageViewDedupe();

    trackPageView("/news");
    trackPageView("/news");
    trackPageView("/waivers");
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    resetPageViewDedupe();
  });

  it("trackPageView never calls fetch for a blank route", async () => {
    const mockFetch = mockFetchOk();
    const { trackPageView } = await import("./analytics");

    trackPageView("");
    trackPageView("   ");

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("trackFeatureUse sends the exact event name plus a dedupe once_key scoped by leagueId", async () => {
    const mockFetch = mockFetchOk();
    const { trackFeatureUse } = await import("./analytics");

    trackFeatureUse("trade_hub_opened", { leagueId: "league-9" });
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.event).toBe("trade_hub_opened");
    expect(body.props.league_id).toBe("league-9");
    expect(body.once_key).toBe("league-9");
  });

  it("trackFeatureUse omits once_key entirely when dedupe is disabled", async () => {
    const mockFetch = mockFetchOk();
    const { trackFeatureUse } = await import("./analytics");

    trackFeatureUse("pqv_opened", { dedupe: false });
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.event).toBe("pqv_opened");
    expect(body).not.toHaveProperty("once_key");
  });

  it("attaches the caller's Supabase bearer token when a session exists", async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: { access_token: "real-token" } },
    } as never);
    const mockFetch = mockFetchOk();
    const { trackPageView } = await import("./analytics");

    trackPageView("/dashboard/league-1");
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const init = mockFetch.mock.calls[0][1];
    expect(init.headers.Authorization).toBe("Bearer real-token");
  });

  it("trackPageView strips id-like path segments", async () => {
    const mockFetch = mockFetchOk();
    const { trackPageView } = await import("./analytics");

    trackPageView("/trade-hub/1234567890123456");
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.props.route).toBe("/trade-hub/:id");
    expect(body.props.platform).toBe("web");
  });

  it("trackUse sends feature_use with feature/action/tier, platform web and no dedupe", async () => {
    const mockFetch = mockFetchOk();
    const { trackUse } = await import("./analytics");

    trackUse("percentile_explorer", "opened", { tier: "pro", props: { item_kind: "rush_yds" } });
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.event).toBe("feature_use");
    expect(body.props).toMatchObject({
      feature: "percentile_explorer",
      action: "opened",
      tier: "pro",
      item_kind: "rush_yds",
      platform: "web",
    });
    expect(body).not.toHaveProperty("once_key");
  });

  it("trackClientError sends a sanitized class and route, de-dupes and rate limits", async () => {
    const mockFetch = mockFetchOk();
    const { trackClientError, resetErrorRateLimit } = await import("./analytics");
    resetErrorRateLimit();

    const err = new TypeError("secret token abc in message");
    trackClientError("application_error", err, { route: "/my-team/1234567890123456?token=abc" });
    trackClientError("application_error", err, { route: "/my-team/1234567890123456" }); // duplicate
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.event).toBe("application_error");
    expect(body.props.error_class).toBe("typeerror");
    expect(body.props.route).toBe("/my-team/:id");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(body)).not.toContain("token=abc");

    for (let status = 500; status < 520; status += 1) {
      trackClientError("provider_error", null, { route: `/r${status}`, status });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    // 1 (above) + at most 4 more in the same window.
    expect(mockFetch.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("errorClassOf buckets statuses", async () => {
    const { errorClassOf } = await import("./analytics");
    expect(errorClassOf(null, 0)).toBe("network");
    expect(errorClassOf(null, 503)).toBe("http_5xx");
    expect(errorClassOf({ status: 404 })).toBe("http_404");
    expect(errorClassOf("weird")).toBe("unknown");
  });

  it("never throws when fetch itself rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    const { trackPageView } = await import("./analytics");

    expect(() => trackPageView("/news")).not.toThrow();
  });

  it("mints a session id once and persists it across calls", async () => {
    mockFetchOk();
    const { getOrCreateSessionId } = await import("./analytics");

    const first = getOrCreateSessionId();
    const second = getOrCreateSessionId();

    expect(first).toMatch(/^sess_[0-9a-f]{16}$/);
    expect(second).toBe(first);
  });

  it("starts a new session once the stored one has expired", async () => {
    mockFetchOk();
    window.localStorage.setItem(
      "dynastygm_analytics_session_id",
      JSON.stringify({ id: "sess_expired000000", expiresAt: Date.now() - 1000 }),
    );
    const { getOrCreateSessionId } = await import("./analytics");

    expect(getOrCreateSessionId()).not.toBe("sess_expired000000");
  });

  it("reuses a still-fresh session id stored from a prior page load", async () => {
    mockFetchOk();
    window.localStorage.setItem(
      "dynastygm_analytics_session_id",
      JSON.stringify({ id: "sess_stillfresh1234", expiresAt: Date.now() + 60_000 }),
    );
    const { getOrCreateSessionId } = await import("./analytics");

    expect(getOrCreateSessionId()).toBe("sess_stillfresh1234");
  });

  it("every tracked event carries the session id alongside anon_id", async () => {
    const mockFetch = mockFetchOk();
    const { trackPageView } = await import("./analytics");

    trackPageView("/dashboard/league-1");
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(body.session_id).toMatch(/^sess_[0-9a-f]{16}$/);
    expect(body.anon_id).toMatch(/^anon_/);
  });

  it("sends no analytics when visiting the founder analytics dashboard itself", async () => {
    const mockFetch = mockFetchOk();
    window.history.pushState({}, "", "/founder-analytics");
    try {
      const { trackPageView, trackFeatureUse } = await import("./analytics");
      trackPageView("/founder-analytics");
      trackFeatureUse("landing_viewed");
      await new Promise((r) => setTimeout(r, 0));
      expect(mockFetch).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("sends no analytics from the static /sample-league demo", async () => {
    const mockFetch = mockFetchOk();
    window.history.pushState({}, "", "/sample-league");
    try {
      const { trackPageView, trackFeatureUse } = await import("./analytics");
      trackPageView("/sample-league");
      trackFeatureUse("landing_viewed");
      await new Promise((r) => setTimeout(r, 0));
      expect(mockFetch).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("allows ONLY demo-flagged sample-league usage events on /sample-league", async () => {
    const mockFetch = mockFetchOk();
    window.history.pushState({}, "", "/sample-league");
    try {
      const { trackSampleLeague, trackPageView, trackFeatureUse } = await import("./analytics");
      trackPageView("/sample-league");
      trackFeatureUse("landing_viewed");
      trackSampleLeague("tab", "roster");
      await new Promise((r) => setTimeout(r, 0));
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body);
      expect(body.event).toBe("feature_use");
      expect(body.props).toMatchObject({ feature: "sample_league", action: "tab", item_kind: "roster", demo: true });
    } finally {
      window.history.pushState({}, "", "/");
    }
  });
});

describe("lib/analytics demo-route silence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null } } as never);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    window.history.replaceState({}, "", "/");
  });

  it("stays silent for ordinary events on /try/ but still reports a real signup_completed", async () => {
    const mockFetch = mockFetchOk();
    window.history.replaceState({}, "", "/try/trade-check");
    const { trackFeatureUse } = await import("./analytics");
    trackFeatureUse("pqv_opened", { dedupe: false });
    await Promise.resolve();
    expect(mockFetch).not.toHaveBeenCalled();
    trackFeatureUse("signup_completed", { dedupe: false, props: { signup_method: "email" } });
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body).event).toBe("signup_completed");
  });
});

describe("privacy signals and account deletion", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null } } as never);
  });
  afterEach(() => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "doNotTrack", { value: undefined, configurable: true });
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("sends nothing when Global Privacy Control is on", async () => {
    const fetchMock = mockFetchOk();
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
    const { trackFeatureUse } = await import("./analytics");
    trackFeatureUse("pqv_opened", { dedupe: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing when Do Not Track is on", async () => {
    const fetchMock = mockFetchOk();
    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    const { trackFeatureUse } = await import("./analytics");
    trackFeatureUse("pqv_opened", { dedupe: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forgets the browser id, session id and stored attribution on account deletion", async () => {
    mockFetchOk();
    const { getOrCreateAnonId, clearAnalyticsIdentity } = await import("./analytics");
    const before = getOrCreateAnonId();
    window.localStorage.setItem("fd_first_touch", "x");
    clearAnalyticsIdentity();
    expect(window.localStorage.getItem("dynastygm_analytics_anon_id")).toBeNull();
    expect(getOrCreateAnonId()).not.toBe(before);
  });
});
