import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EmbeddedCheckoutModal } from "@/components/EmbeddedCheckoutModal";

vi.mock("@stripe/stripe-js", () => ({ loadStripe: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@stripe/react-stripe-js", () => ({
  EmbeddedCheckoutProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  EmbeddedCheckout: () => <div data-testid="stripe-form" />,
}));

describe("EmbeddedCheckoutModal layout", () => {
  it("is a named modal dialog on the shared Sheet, the form is its scroll area, and Escape closes it", () => {
    const onClose = vi.fn();
    render(<EmbeddedCheckoutModal clientSecret="cs_x" publishableKey="pk_test_x" onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Checkout" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByTestId("stripe-form").closest(".ui-sheet-body")).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByLabelText("Close Checkout")).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a config message instead of a form when there is no publishable key", () => {
    render(<EmbeddedCheckoutModal clientSecret="cs_x" publishableKey="" onClose={() => {}} />);
    expect(screen.getByText(/isn't configured/)).toBeInTheDocument();
  });
});
