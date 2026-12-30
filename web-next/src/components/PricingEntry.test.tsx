import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PricingEntry } from "./PricingEntry";
import { useAuth } from "@/context/AuthContext";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/components/PublicPricingContent", () => ({ PublicPricingContent: () => <div>public pricing</div> }));
vi.mock("@/components/LoadingScreen", () => ({ LoadingScreen: () => <div>loading</div> }));

describe("PricingEntry", () => {
  it("shows public pricing to a signed-out visitor", () => {
    vi.mocked(useAuth).mockReturnValue({ session: null, loading: false } as unknown as ReturnType<typeof useAuth>);
    render(<PricingEntry />);
    expect(screen.getByText("public pricing")).toBeInTheDocument();
  });

  it("never shows the public Create your account page to a signed-in visitor while it redirects to /premium", () => {
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u" } }, loading: false } as unknown as ReturnType<typeof useAuth>);
    render(<PricingEntry />);
    expect(screen.queryByText("public pricing")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/premium");
  });
});
