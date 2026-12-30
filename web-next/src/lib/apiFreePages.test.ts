import { describe, expect, it } from "vitest";

import { pageNeedsNoApi } from "./apiFreePages";

describe("pageNeedsNoApi", () => {
  it("is true for published text pages and their children", () => {
    for (const path of ["/legal/terms", "/support", "/contact", "/methodology", "/privacy", "/start-your-first-league"]) expect(pageNeedsNoApi(path)).toBe(true);
  });
  it("is false for anything that waits on data, and for look-alike prefixes", () => {
    for (const path of ["/", "/dashboard/x", "/legalese", "/account", null, undefined]) expect(pageNeedsNoApi(path)).toBe(false);
  });
});
