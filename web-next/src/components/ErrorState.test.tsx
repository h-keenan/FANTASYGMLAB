import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ErrorState } from "./ErrorState";
import { FREE_LEAGUE_CAP_MESSAGE, isFreeLeagueLockedBody } from "@/lib/freeLeagueCap";

describe("Free league cap", () => {
  it("renders the locked upgrade card instead of an error", () => {
    render(<ErrorState message={FREE_LEAGUE_CAP_MESSAGE} />);
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(screen.getByText("Your Free plan includes one league")).toBeTruthy();
  });

  it("recognises only the locked league payload", () => {
    expect(isFreeLeagueLockedBody({ league_locked: true, reason: "free_league_cap" })).toBe(true);
    expect(isFreeLeagueLockedBody({ reason: "free_league_cap" })).toBe(false);
    expect(isFreeLeagueLockedBody(null)).toBe(false);
  });
});

describe("ErrorState raw exception text", () => {
  it("replaces a raw exception with friendly copy and keeps it behind Details", () => {
    render(<ErrorState message="rankingsResult.players is not iterable" />);
    expect(screen.getByRole("alert")).toHaveTextContent("This didn't load");
    expect(screen.getByRole("alert")).not.toHaveTextContent("not iterable");
    expect(screen.getByTestId("error-details")).toHaveTextContent("rankingsResult.players is not iterable");
  });
});

describe("ErrorState", () => {
  it("shows the message and calls onRetry when the button is pressed", () => {
    const onRetry = vi.fn();
    render(<ErrorState message="The request timed out. Check your connection and try again." onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent("The request timed out");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("ErrorState one layout", () => {
  it("says what could not be loaded as the headline, with the cause under it and one Try again", () => {
    render(<ErrorState title="Your players didn't load" message="The request timed out." onRetry={vi.fn()} />);
    const card = screen.getByTestId("error-state");
    expect(card).toHaveTextContent("Your players didn't load");
    expect(card).toHaveTextContent("The request timed out.");
    expect(card).not.toHaveTextContent("Something went wrong");
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    expect(screen.getByTestId("help-link")).toBeInTheDocument();
  });

  it("uses the same card inline (compact) without the Tell us link, and without a generic headline", () => {
    render(<ErrorState compact message="Your saved leagues didn't load" onRetry={vi.fn()} />);
    const card = screen.getByTestId("error-state-compact");
    expect(card).toHaveTextContent("Your saved leagues didn't load");
    expect(card).not.toHaveTextContent("Something went wrong");
    expect(screen.queryByTestId("help-link")).toBeNull();
  });
});

describe("ErrorState compact", () => {
  it("shows the reason it is given, with its own Try again", () => {
    const onRetry = vi.fn();
    render(<ErrorState compact message="That league name is not allowed." onRetry={onRetry} />);
    expect(screen.getByTestId("error-state-compact")).toHaveTextContent("That league name is not allowed.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps the generic line for a raw exception", () => {
    render(<ErrorState compact message="x.players is not iterable" />);
    expect(screen.getByTestId("error-state-compact")).toHaveTextContent("This didn't load");
    expect(screen.getByTestId("error-state-compact")).not.toHaveTextContent("iterable");
  });

  it("handles an expired session like the full state instead of looping Try again", () => {
    render(<ErrorState compact message="Your session has expired. Sign in again." onRetry={vi.fn()} />);
    expect(screen.getByTestId("error-state-session")).toBeTruthy();
    expect(screen.queryByTestId("error-state-compact")).toBeNull();
  });
});

describe("ErrorState login needed", () => {
  const YAHOO = "Your Yahoo connection expired. Tap Connect Yahoo to sign in again.";
  const ESPN = "This ESPN league is private. Connect your ESPN login so FantasyDesk can read it, or ask your league manager to make it viewable.";

  it("offers Reconnect Yahoo, not only Try again", () => {
    const onRetry = vi.fn();
    render(<ErrorState message={YAHOO} onRetry={onRetry} />);
    expect(screen.getByTestId("error-state-login-yahoo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconnect Yahoo" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("stops loading until you connect Yahoo again");
  });

  it("offers Sign in to ESPN for a private league and a rejected login", () => {
    const { unmount } = render(<ErrorState message={ESPN} onRetry={() => undefined} />);
    expect(screen.getByRole("button", { name: "Sign in to ESPN" })).toBeTruthy();
    unmount();
    render(<ErrorState message="ESPN didn't accept your saved login, or that account can't see this league." />);
    expect(screen.getByRole("button", { name: "Sign in to ESPN" })).toBeTruthy();
  });

  it("does not turn other errors into a login prompt", () => {
    render(<ErrorState message="Yahoo didn't respond. Please try again in a moment." onRetry={() => undefined} />);
    expect(screen.queryByTestId("error-state-login-yahoo")).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("a failed read tries again by itself", () => {
  it("when the person comes back to the page or the signal returns, and stops once it is gone", () => {
    const retry = vi.fn();
    const { unmount } = render(<ErrorState message="Your moves did not load." onRetry={retry} />);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(retry).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("online"));
    expect(retry).toHaveBeenCalledTimes(2);
    unmount();
    window.dispatchEvent(new Event("online"));
    expect(retry).toHaveBeenCalledTimes(2);
  });
});

describe("ErrorState look", () => {
  it("makes Try again the quiet outline and a non-retry step the main button, with no icon", () => {
    const { unmount } = render(<ErrorState message="Your roster didn't load" onRetry={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-secondary");
    expect(screen.getByTestId("error-state").querySelector("svg")).toBeNull();
    unmount();
    render(<ErrorState message="Your session has expired. Sign in again." onRetry={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Sign in again" })).toHaveClass("btn-primary");
  });

  it("drops a trailing Try again sentence from the headline, since the button says it", () => {
    render(<ErrorState message="Players didn't load. Try again." onRetry={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Players didn't load.");
    expect(screen.getByRole("alert")).not.toHaveTextContent("Try again");
  });

  it("compact is one row: a text Try again, and no cause line for the generic connection message", () => {
    render(<ErrorState compact title="Trades didn't load" message="Could not reach the server. Check your connection and try again." onRetry={vi.fn()} />);
    const row = screen.getByTestId("error-state-compact");
    expect(row).toHaveTextContent("Trades didn't load");
    expect(row).not.toHaveTextContent("connection");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-ghost");
  });

  it("compact keeps a cause that says something", () => {
    render(<ErrorState compact title="Trades didn't load" message="Sleeper didn't answer." onRetry={vi.fn()} />);
    expect(screen.getByTestId("error-state-compact")).toHaveTextContent("Sleeper didn't answer.");
  });
});
