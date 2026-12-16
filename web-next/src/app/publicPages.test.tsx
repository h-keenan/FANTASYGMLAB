import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null, loading: false }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), notFound: () => { throw new Error("not found"); } }));

import PrivacyPage, { metadata as privacyMeta } from "./privacy/page";
import TermsPage, { metadata as termsMeta } from "./terms/page";
import RefundPage, { metadata as refundMeta } from "./refund/page";
import SupportPage, { metadata as supportMeta } from "./support/page";
import ContactPage, { metadata as contactMeta } from "./contact/page";
import PricingPage, { metadata as pricingMeta } from "./pricing/page";
import { generateMetadata as legalMeta } from "./legal/[pageKey]/page";
import sitemap from "./sitemap";
import { SUPPORT_EMAIL } from "@/lib/support";

describe("public pages (readable signed out)", () => {
  it("/privacy, /terms and /refund render the shared legal content", () => {
    const { unmount } = render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeTruthy();
    unmount();
    const t = render(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeTruthy();
    t.unmount();
    render(<RefundPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Refunds and Cancellation" })).toBeTruthy();
  });

  it("/support and /contact show the real support address and share one canonical", () => {
    const s = render(<SupportPage />);
    expect(screen.getByRole("link", { name: SUPPORT_EMAIL })).toBeTruthy();
    s.unmount();
    render(<ContactPage />);
    expect(screen.getByRole("link", { name: SUPPORT_EMAIL })).toBeTruthy();
    expect(contactMeta.alternates?.canonical).toBe(supportMeta.alternates?.canonical);
  });

  it("/pricing renders public plans without a session", () => {
    render(<PricingPage />);
    expect(screen.getByRole("button", { name: "Create your account" })).toBeTruthy();
  });

  it("every page has a title, description and canonical", () => {
    for (const m of [privacyMeta, termsMeta, refundMeta, supportMeta, contactMeta, pricingMeta]) {
      expect(m.title).toBeTruthy();
      expect(m.description).toBeTruthy();
      expect(m.alternates?.canonical).toBeTruthy();
    }
    expect(privacyMeta.alternates?.canonical).toBe("https://app.fantasygmlab.com/privacy");
  });

  it("/legal/terms keeps working and points at the short canonical", async () => {
    const m = await legalMeta({ params: Promise.resolve({ pageKey: "terms" }) });
    expect(m.alternates?.canonical).toBe("https://app.fantasygmlab.com/terms");
  });

  it("all new pages are in the sitemap", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    const urls = (await sitemap()).map((e) => e.url);
    for (const p of ["/pricing", "/support", "/contact", "/terms", "/privacy", "/refund", "/legal/refund"]) {
      expect(urls).toContain(`https://app.fantasygmlab.com${p}`);
    }
  });
});
