import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GuestSignOutSheet } from "./GuestSignOutSheet";

vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div>SignInForm</div> }));

describe("GuestSignOutSheet", () => {
  it("says the leagues cannot be recovered and only leaves on the button that says so", async () => {
    const onLeave = vi.fn().mockResolvedValue(undefined);
    render(<GuestSignOutSheet open onClose={vi.fn()} onLeave={onLeave} />);
    expect(screen.getByText(/cannot be recovered/)).toBeInTheDocument();
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sign out and lose guest data" }));
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
  });

  it("offers an account first, without signing out", () => {
    const onLeave = vi.fn();
    render(<GuestSignOutSheet open onClose={vi.fn()} onLeave={onLeave} />);
    fireEvent.click(screen.getByRole("button", { name: "Create a free account" }));
    expect(screen.getByText("SignInForm")).toBeInTheDocument();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("asks about the account they already have in its own words", () => {
    render(<GuestSignOutSheet open reason="existing" onClose={vi.fn()} onLeave={vi.fn()} />);
    expect(screen.getByText("Sign in to an existing account?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to sign in" })).toBeInTheDocument();
  });
});
