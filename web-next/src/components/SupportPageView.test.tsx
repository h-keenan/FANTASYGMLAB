import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { SupportPageView, relatedLinks } from "./SupportPageView";

describe("SupportPageView", () => {
  it("keeps the Pricing link for web visitors", () => {
    expect(renderToStaticMarkup(<SupportPageView heading="Support" />)).toContain('href="/pricing"');
  });
  it("the iPhone app's page has no Pricing link but keeps the rest", () => {
    const html = renderToStaticMarkup(<SupportPageView heading="Support" inApp />);
    expect(html).not.toContain("/pricing");
    expect(relatedLinks(true).map((l) => l.href)).toEqual(["/refund", "/terms", "/privacy"]);
  });
});
