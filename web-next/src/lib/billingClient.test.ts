import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./api";
import { BILLING_SLOW_MESSAGE, BILLING_STATUS_UNKNOWN_MESSAGE } from "./badDayCopy";
import { billingEndpoint, billingRequest } from "./billingClient";
import { env } from "./env";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("billingClient", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("targets Supabase edge functions by default and the deprecated FastAPI routes on rollback", () => {
    expect(billingEndpoint("billing-plans", "supabase")).toBe(`${env.supabaseUrl}/functions/v1/billing-plans`);
    expect(billingEndpoint("create-checkout-session", "supabase")).toMatch(/\/functions\/v1\/create-checkout-session$/);
    expect(billingEndpoint("billing-portal-session", "fastapi")).toBe(`${env.apiBaseUrl}/v1/billing/portal`);
    expect(billingEndpoint("create-checkout-session", "fastapi")).toBe(`${env.apiBaseUrl}/v1/billing/checkout`);
    expect(billingEndpoint("billing-plans", "fastapi")).toBe(`${env.apiBaseUrl}/v1/billing/plans`);
  });

  it("sends the user JWT as Authorization and the anon key as apikey", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, client_secret: "cs_1" }));
    const out = await billingRequest<{ client_secret: string }>("create-checkout-session", "user-jwt", {
      method: "POST",
      jsonBody: { tier: "pro", interval: "monthly" },
      backend: "supabase",
    });
    expect(out.client_secret).toBe("cs_1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/functions\/v1\/create-checkout-session$/);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer user-jwt");
    expect(init.headers.apikey).toBe(env.supabaseAnonKey);
    expect(JSON.parse(init.body)).toEqual({ tier: "pro", interval: "monthly" });
  });

  it("does not send apikey on the FastAPI rollback path", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    await billingRequest("billing-plans", "user-jwt", { backend: "fastapi" });
    expect(fetchMock.mock.calls[0][1].headers.apikey).toBeUndefined();
  });

  it("normalizes edge-function {error}, FastAPI {detail} and gateway {msg} into ApiError", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, error: "No billing account found for this user yet." }, 404));
    await expect(billingRequest("billing-portal-session", "t", { method: "POST", backend: "supabase" })).rejects.toMatchObject({
      status: 404,
      message: "No billing account found for this user yet.",
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "Could not start checkout." }, 502));
    await expect(billingRequest("create-checkout-session", "t", { method: "POST", backend: "fastapi" })).rejects.toBeInstanceOf(ApiError);
    fetchMock.mockResolvedValueOnce(jsonResponse({ msg: "Invalid JWT" }, 401));
    await expect(billingRequest("billing-plans", "t")).rejects.toMatchObject({ status: 401, message: "Invalid JWT" });
  });

  it("maps transport failure to ApiError status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("network"));
    await expect(billingRequest("billing-plans", "t")).rejects.toMatchObject({ status: 0 });
  });
});

describe("billingRequest timeouts", () => {
  const abortOnSignal = (_url: unknown, init: { signal: AbortSignal }) =>
    new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("a", "AbortError"))));
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a plans read times out at 15s with retry copy", async () => {
    vi.stubGlobal("fetch", vi.fn(abortOnSignal));
    const p = billingRequest("billing-plans", "tok", { backend: "supabase" });
    const assertion = expect(p).rejects.toMatchObject({ message: BILLING_SLOW_MESSAGE, code: "client_timeout" });
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  it("a checkout write is not cut at 15s and says the outcome is unknown at 30s", async () => {
    vi.stubGlobal("fetch", vi.fn(abortOnSignal));
    const p = billingRequest("create-checkout-session", "tok", { method: "POST", jsonBody: {}, backend: "supabase" });
    let settled = false;
    const assertion = expect(p).rejects.toMatchObject({ message: BILLING_STATUS_UNKNOWN_MESSAGE });
    p.catch(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });
});
