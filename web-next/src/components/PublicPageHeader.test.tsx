import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LegalPageView } from "./LegalPageView";
import { PublicPageHeader } from "./PublicPageHeader";
import { SupportPageView } from "./SupportPageView";

describe("PublicPageHeader", () => {
  it("is a back link, an optional kicker, the one h1 and a lede", () => {
    render(<PublicPageHeader title="Contact us" kicker="Help" lede="We answer by email." />);
    expect(screen.getByRole("link", { name: /FantasyDesk/ })).toHaveAttribute("href", "/");
    expect(screen.getByRole("heading", { level: 1, name: "Contact us" })).toBeInTheDocument();
    expect(screen.getByText("Help")).toBeInTheDocument();
    expect(screen.getByText("We answer by email.")).toBeInTheDocument();
  });

  it("Support and the legal pages render the same header", () => {
    const { unmount } = render(<SupportPageView heading="Support" />);
    expect(screen.getByTestId("public-page-header")).toHaveTextContent("Support");
    unmount();
    render(<LegalPageView pageKey="privacy" />);
    expect(screen.getByTestId("public-page-header")).toBeInTheDocument();
  });
});
