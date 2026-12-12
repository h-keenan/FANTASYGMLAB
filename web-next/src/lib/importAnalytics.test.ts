import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { supabase } from "./supabase";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: vi.fn() } } }));

async function lastBody(mockFetch: ReturnType<typeof vi.fn>) {
  await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
  const calls = mockFetch.mock.calls;
  return JSON.parse((calls[calls.length - 1][1] as { body: string }).body) as {
    event: string;
    props: Record<string, unknown>;
  };
}

describe("lib/importAnalytics (real client emission path)", () => {
  let mockFetch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null } } as never);
    mockFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", mockFetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("keeps the device platform as web and puts the league provider in `provider`", async () => {
    const { trackImportStarted } = await import("./importAnalytics");
    trackImportStarted("espn");
    const body = await lastBody(mockFetch);
    expect(body.event).toBe("league_import_started");
    expect(body.props.platform).toBe("web");
    expect(body.props.provider).toBe("espn");
  });

  it("failed carries a stable reason code and, for a thrown error, a coarse error_class", async () => {
    const { trackImportFailed } = await import("./importAnalytics");
    trackImportFailed("sleeper", "user_not_found");
    expect((await lastBody(mockFetch)).props).toMatchObject({ provider: "sleeper", reason: "user_not_found" });
    mockFetch.mockClear();
    trackImportFailed("yahoo", "exception", Object.assign(new Error("secret text"), { status: 401 }));
    const body = await lastBody(mockFetch);
    expect(body.props).toMatchObject({ provider: "yahoo", reason: "exception", error_class: "http_401" });
    expect(JSON.stringify(body)).not.toContain("secret text");
  });

  it("never lets free text through as a reason", async () => {
    const { sanitizeImportReason } = await import("./importAnalytics");
    expect(sanitizeImportReason("Could not reach the server at https://x")).toBe("other");
    expect(sanitizeImportReason("")).toBe("unavailable");
    expect(sanitizeImportReason("mapping_too_low")).toBe("mapping_too_low");
  });
});
