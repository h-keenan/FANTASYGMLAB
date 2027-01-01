import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ path: "/players/L1", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ push: nav.push, replace: vi.fn() }) }));

import { useBackLink, useBackTrailTracker } from "@/lib/useBackTrail";

function Page() {
  useBackTrailTracker();
  const back = useBackLink({ href: "/dashboard/L1", label: "Today" });
  return <a href={back.href} onClick={back.onClick}>{back.label}</a>;
}

describe("useBackLink", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("steps over history entries this page added after it opened", () => {
    window.history.replaceState({}, "", "/players/L1");
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    const view = render(<Page />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/dashboard/L1"); // nothing behind it: the parent

    act(() => window.history.pushState({}, "", "/players/L1/P1"));
    nav.path = "/players/L1/P1";
    view.rerender(<Page />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/players/L1");

    window.history.pushState({}, "", "/players/L1/P1?tab=stats"); // a tab on the same page, no route change
    window.history.pushState({}, "", "/players/L1/P1?tab=news");
    fireEvent.click(screen.getByRole("link"));
    expect(go).toHaveBeenCalledWith(-3);

    act(() => vi.advanceTimersByTime(500)); // the browser did not move: go by address, never a dead tap
    expect(nav.push).toHaveBeenCalledWith("/players/L1");
  });
});
