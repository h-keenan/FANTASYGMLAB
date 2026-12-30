import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkApiReachable, ServerUnreachableGate } from "./ServerUnreachableGate";
import { recordServerOutcome, resetServerReachabilityForTests, UNREACHABLE_AFTER_FAILURES } from "@/lib/serverReachability";

vi.mock("next/image", () => ({ default: () => null }));
const nav = vi.hoisted(() => ({ pathname: "/dashboard/x" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

function fail() {
  act(() => {
    for (let i = 0; i < UNREACHABLE_AFTER_FAILURES; i++) recordServerOutcome(false);
  });
}

describe("ServerUnreachableGate", () => {
  beforeEach(() => resetServerReachabilityForTests());
  afterEach(() => vi.restoreAllMocks());

  it("renders nothing while the server is reachable", () => {
    render(<ServerUnreachableGate />);
    expect(screen.queryByTestId("server-unreachable")).toBeNull();
  });

  it("shows the page with a Try again button after repeated failures", () => {
    render(<ServerUnreachableGate />);
    fail();
    expect(screen.getByTestId("server-unreachable")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Can't reach FantasyDesk" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("stays down and says so when Try again still gets no answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    render(<ServerUnreachableGate />);
    fail();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("server-unreachable-note").textContent).toMatch(/Still cannot connect/));
    vi.unstubAllGlobals();
  });
});

describe("ServerUnreachableGate scope", () => {
  beforeEach(() => resetServerReachabilityForTests());
  afterEach(() => {
    nav.pathname = "/dashboard/x";
    vi.unstubAllGlobals();
  });

  it("never covers a published text page", () => {
    nav.pathname = "/legal/terms";
    render(<ServerUnreachableGate />);
    fail();
    expect(screen.queryByTestId("server-unreachable")).toBeNull();
  });

  it("does not reload the page when the server answers again, so typed text survives", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200 }));
    render(<ServerUnreachableGate />);
    fail();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByTestId("server-unreachable")).toBeNull());
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("checkApiReachable", () => {
  it("counts any HTTP answer as reachable and a thrown fetch as not", async () => {
    expect(await checkApiReachable(vi.fn().mockResolvedValue({ status: 503 }) as unknown as typeof fetch)).toBe(true);
    expect(await checkApiReachable(vi.fn().mockRejectedValue(new TypeError("x")) as unknown as typeof fetch)).toBe(false);
  });
});
