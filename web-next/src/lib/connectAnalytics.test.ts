import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.hoisted(() => vi.fn());
vi.mock("./analytics", () => ({ trackUse }));

import { connectSurfaceOf, leagueCountBucket, trackConnectCta, trackConnectPlatform, trackLeaguesFound } from "./connectAnalytics";

beforeEach(() => trackUse.mockClear());

describe("connect analytics", () => {
  it("buckets the number of leagues", () => {
    expect([0, 1, 2, 3, 4, 12].map(leagueCountBucket)).toEqual(["0", "1", "2_3", "2_3", "4_plus", "4_plus"]);
    expect(leagueCountBucket(Number.NaN)).toBe("0");
  });

  it("sends fixed tokens only", () => {
    trackConnectCta("sticky");
    trackConnectPlatform("espn");
    trackLeaguesFound(3);
    expect(trackUse.mock.calls).toEqual([
      ["connect_funnel", "cta_clicked", { props: { source_surface: "sticky" } }],
      ["connect_funnel", "platform_selected", { props: { provider: "espn" } }],
      ["connect_funnel", "leagues_found", { props: { result: "2_3", provider: "sleeper" } }],
    ]);
  });

  it("tells the header from a page block", () => {
    expect(connectSurfaceOf("public_header")).toBe("header");
    expect(connectSurfaceOf("seo_page")).toBe("public_page");
  });
});
