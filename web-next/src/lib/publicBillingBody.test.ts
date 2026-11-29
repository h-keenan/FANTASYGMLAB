import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPublicBillingBody, resetPublicBillingBody } from "./publicBillingBody";
import { fetchPublicBillingPlans } from "./publicPricing";
import { fetchPublicTrialDays } from "./landingTrial";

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

  it("the trial headline and the pricing block share one request", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ trial_days: 7, plans: [] }), { status: 200 }));
    const [days] = await Promise.all([fetchPublicTrialDays(), fetchPublicBillingPlans()]);
    expect(days).toBe(7);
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
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ trial_days: 5 }), { status: 200 }));
    const aborted = new AbortController();
    const first = fetchPublicTrialDays(aborted.signal);
    const second = fetchPublicTrialDays();
    aborted.abort();
    expect(await first).toBeNull();
    expect(await second).toBe(5);
  });
});
