import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** /dashboard and the trade picker both send someone on by their saved leagues. A read that failed must never look like "no leagues". */
const { replace, read, router, auth } = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, read: vi.fn(), router: { replace, push: vi.fn() }, auth: { session: { user: { id: "u1" } }, loading: false } };
});
vi.mock("@/lib/useAppRouter", () => ({ useRouter: () => router }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ select: () => read() }) } }));
vi.mock("@/lib/api", () => ({ api: { getDevicePreferences: () => Promise.resolve({ last_league: null }) } }));
vi.mock("@/lib/tradeBridge", async (original) => ({ ...(await original<object>()), bridgeTradeFromSearch: () => ({ give: ["1"], get: ["2"] }), analyzerBridgePath: (id: string) => `/analyzer/${id}` }));

import DashboardIndexPage from "./dashboard/page";
import TradeAnalyzerBridgePage from "./trade-analyzer/bridge/page";

const one = { data: [{ league_id: "L1", league_name: "One", is_default: true, archived_at: null }], error: null };

describe.each([
  ["dashboard", DashboardIndexPage],
  ["trade picker", TradeAnalyzerBridgePage],
])("%s", (_name, Page) => {
  beforeEach(() => {
    replace.mockReset();
    read.mockReset();
  });

  it.each([
    ["answers with an error", () => Promise.resolve({ data: null, error: { message: "network down" } })],
    ["is rejected", () => Promise.reject(new Error("network down"))],
  ])("offers Try again when the read %s, and goes on once it works", async (_case, fail) => {
    read.mockImplementation(fail);
    render(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load your leagues");
    expect(replace).not.toHaveBeenCalled();
    read.mockResolvedValue(one);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace.mock.calls[0][0]).toContain("L1");
  });

  it("sends someone who really has no league to connect one", async () => {
    read.mockResolvedValue({ data: [], error: null });
    render(<Page />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/connect-league"));
  });
});
