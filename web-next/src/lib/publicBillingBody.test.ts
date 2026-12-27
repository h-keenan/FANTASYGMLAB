import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPublicBillingBody, resetPublicBillingBody } from "./publicBillingBody";
import { fetchPublicBillingPlans } from "./publicPricing";

describe("publicBillingBody", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    resetPublicBillingBody();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("two readers of the public plans share one request", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ plans: [] }), { status: 200 }));
    await Promise.all([fetchPublicBillingPlans(), fetchPublicBillingPlans()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not pin a failed read", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    expect(await fetchPublicBillingBody("https://x.test", "k")).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ trial_days: 3 }), { status: 200 }));
    expect(await fetchPublicBillingBody("https://x.test", "k")).toEqual({ trial_days: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not let one consumer's abort cancel the shared request", async () => {
    const plan = { tier: "pro", interval: "annual", label: "Annual", price: "$1.00", cadence: "per year", features: [] };
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ plans: [plan] }), { status: 200 }));
    const aborted = new AbortController();
    const first = fetchPublicBillingPlans(aborted.signal);
    const second = fetchPublicBillingPlans();
    aborted.abort();
    expect(await first).toBeNull();
    expect(await second).toEqual([plan]);
  });
});
