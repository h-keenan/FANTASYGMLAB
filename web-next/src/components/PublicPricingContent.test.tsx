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
  it("never shows a price when the public fetch fails: a message and Try again, account creation still works", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false });
    const { container } = render(<PublicPricingContent />);

    expect(screen.getByRole("heading", { name: "Make the right call every week" })).toBeInTheDocument();
    expect(await screen.findByText("Plans could not load. Check your connection and try again.")).toBeInTheDocument();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/\$\d/);
    // The enforced Free vs Pro rows are on the page, not hidden.
    expect(screen.getByText("Trade Hub ideas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create your account" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(vi.mocked(global.fetch).mock.calls.length).toBeGreaterThanOrEqual(1));
  });

  it("shows no price while the plans are still loading", () => {
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {}));
    const { container } = render(<PublicPricingContent />);
    expect(container.textContent).not.toMatch(/\$\d/);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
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
    expect(mockPush).toHaveBeenCalledWith("/#sign-in");
  });

  it("offers a plain sign-in link for an existing account", () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false });
    render(<PublicPricingContent />);

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/#sign-in");
  });
});
