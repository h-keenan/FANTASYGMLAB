// @vitest-environment node
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";
import { CSP_HEADER_NAME } from "@/lib/csp";

describe("security headers", () => {
  it("does not advertise the framework", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("keeps the baseline headers on every route", async () => {
    const rules = await nextConfig.headers!();
    const keys = rules[0].headers.map((h) => h.key);
    expect(keys).toEqual(
      expect.arrayContaining(["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security", "Permissions-Policy"]),
    );
  });

  it("stays report-only until the Stripe checkout sources are allowed (docs/web-security-headers.md)", () => {
    expect(CSP_HEADER_NAME).toBe("Content-Security-Policy-Report-Only");
  });
});
