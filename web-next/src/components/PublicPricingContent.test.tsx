import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PublicPricingContent } from "./PublicPricingContent";
import { readProtectedReturnPath } from "@/lib/protectedRouteReturn";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
}));

beforeEach(() => {
  mockPush.mockClear();
  window.localStorage.clear();
  window.history.pushState({}, "", "/premium");
});

describe("PublicPricingContent", () => {
  it("renders the offline fallback plans when the public fetch fails", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false });
    render(<PublicPricingContent />);

    expect(screen.getByRole("heading", { name: "Make the right call every week" })).toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    const radios = screen.getAllByRole("radio");
    // Annual first and selected, with the real saving (1 - 19.99 / (3.99 * 12) = 58%) and the per-month equivalent.
    expect(radios[0]).toHaveTextContent("$19.99");
    expect(radios[0]).toHaveTextContent("Save 58%");
    expect(radios[0]).toHaveTextContent("About $1.67 a month, billed yearly");
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[1]).toHaveTextContent("$3.99");
    // The enforced Free vs Pro rows are on the page, not hidden.
    expect(screen.getByText("Trade Hub ideas")).toBeInTheDocument();
    expect(screen.getByText("Free: first 2")).toBeInTheDocument();
    fireEvent.click(radios[1]);
    expect(screen.getAllByRole("radio")[1]).toHaveAttribute("aria-checked", "true");
  });

  it("swaps in live plan data when the public billing-plans function responds", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        plans: [{ tier: "pro", interval: "monthly", label: "Monthly", price: "$4.99", cadence: "per month", features: ["A live feature"] }],
      }),
    });
    render(<PublicPricingContent />);

    expect((await screen.findAllByText("$4.99")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("radio")).toHaveLength(1);
  });

  it("stores the current path before sending a visitor to create an account", () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false });
    render(<PublicPricingContent />);

    fireEvent.click(screen.getByRole("button", { name: "Create your account" }));
    expect(readProtectedReturnPath(window.localStorage)).toBe("/premium");
    expect(mockPush).toHaveBeenCalledWith("/");
  });

  it("offers a plain sign-in link for an existing account", () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false });
    render(<PublicPricingContent />);

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/");
  });
});
