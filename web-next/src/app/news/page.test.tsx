import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { access_token: "tok" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session, loading: false }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackClientError: vi.fn() }));
const defaultLeagueState = vi.hoisted(() => ({ value: { league: { only: { leagueId: "l1", leagueName: "Test League" } } as unknown, failed: false, retry: () => {} } }));
vi.mock("@/lib/useDefaultLeague", () => ({ useDefaultLeagueState: () => defaultLeagueState.value }));
vi.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {}, api: { getNews: vi.fn(), getPlayerNews: vi.fn(), getLeagueAlerts: vi.fn() } }));
// The recap tab has its own tests; the real one loads a big file and times out on a busy machine.
vi.mock("@/components/NewsLeagueTab", () => ({ NewsLeagueTab: () => null }));
vi.mock("@/components/NewsContent", () => ({
  NewsContent: ({ alerts, alertsFailed, onRetryAlerts, tab, onTabChange, playerName, leagueTab }: { leagueTab?: unknown; alerts: { items: unknown[] } | null; alertsFailed: boolean; onRetryAlerts: () => void; tab: string; onTabChange: (t: "nfl" | "league") => void; playerName: string | null }) => (
    <div>
      <button data-testid="news" data-failed={String(alertsFailed)} data-items={alerts ? alerts.items.length : "none"} onClick={onRetryAlerts} />
      <button data-testid="tab" data-tab={tab} data-player={playerName ?? ""} onClick={() => onTabChange("nfl")} />
      {leagueTab as React.ReactNode}
    </div>
  ),
}));

import { api } from "@/lib/api";
import NewsPage from "./page";

describe("NewsPage", () => {
  beforeEach(() => {
    vi.mocked(api.getNews).mockReset().mockResolvedValue({ ok: true, items: [] } as never);
    vi.mocked(api.getLeagueAlerts).mockReset();
  });

  it("keeps the feed, says your players' news failed, and Retry reads only that part again", async () => {
    vi.mocked(api.getLeagueAlerts).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue({ ok: true, items: [{}] } as never);
    render(<NewsPage />);
    const news = await screen.findByTestId("news");
    await waitFor(() => expect(news).toHaveAttribute("data-failed", "true"));
    fireEvent.click(news);
    await waitFor(() => expect(news).toHaveAttribute("data-items", "1"));
    expect(news).toHaveAttribute("data-failed", "false");
    expect(api.getNews).toHaveBeenCalledTimes(1);
  });

  it("My League says the league lookup failed and offers Try again, never a blank tab", async () => {
    const retry = vi.fn();
    defaultLeagueState.value = { league: null, failed: true, retry };
    window.history.pushState(null, "", "/news?tab=league");
    try {
      vi.mocked(api.getLeagueAlerts).mockResolvedValue({ ok: true, items: [] } as never);
      render(<NewsPage />);
      await screen.findByText("Couldn't find your league just now.");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      defaultLeagueState.value = { league: { only: { leagueId: "l1", leagueName: "Test League" } }, failed: false, retry: () => {} };
      window.history.pushState(null, "", "/news");
    }
  });

  it("shows plain words, not the browser's own error, when the feed fails", async () => {
    vi.mocked(api.getLeagueAlerts).mockResolvedValue({ ok: true, items: [] } as never);
    vi.mocked(api.getNews).mockRejectedValue(new Error("Failed to fetch"));
    render(<NewsPage />);
    await screen.findByText(/Couldn't connect/);
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  });

  it("a new ?player= link replaces the one on screen, and Back returns to the first", async () => {
    vi.mocked(api.getLeagueAlerts).mockResolvedValue({ ok: true, items: [] } as never);
    vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [] } as never);
    window.history.pushState(null, "", "/news?player=A&name=Alpha");
    const { rerender } = render(<NewsPage />);
    await waitFor(() => expect(api.getPlayerNews).toHaveBeenCalledWith("A", 10, expect.anything()));
    window.history.pushState(null, "", "/news?player=B&name=Beta");
    rerender(<NewsPage />);
    await waitFor(() => expect(api.getPlayerNews).toHaveBeenCalledWith("B", 10, expect.anything()));
    await waitFor(() => expect(screen.getByTestId("tab")).toHaveAttribute("data-player", "Beta"));
    window.history.back();
    await waitFor(() => expect(window.location.search).toContain("player=A"));
    rerender(<NewsPage />);
    await waitFor(() => expect(screen.getByTestId("tab")).toHaveAttribute("data-player", "Alpha"));
    window.history.replaceState(null, "", "/");
  });

  it("a tapped tab sticks until the address changes, then the new link's tab wins", async () => {
    vi.mocked(api.getLeagueAlerts).mockResolvedValue({ ok: true, items: [] } as never);
    window.history.pushState(null, "", "/news?tab=league&league=l1&name=Home");
    const { rerender } = render(<NewsPage />);
    await waitFor(() => expect(screen.getByTestId("tab")).toHaveAttribute("data-tab", "league"));
    fireEvent.click(screen.getByTestId("tab"));
    await waitFor(() => expect(screen.getByTestId("tab")).toHaveAttribute("data-tab", "nfl"));
    rerender(<NewsPage />);
    expect(screen.getByTestId("tab")).toHaveAttribute("data-tab", "nfl");
    window.history.pushState(null, "", "/news?tab=league&league=l1&name=Home&week=3");
    rerender(<NewsPage />);
    await waitFor(() => expect(screen.getByTestId("tab")).toHaveAttribute("data-tab", "league"));
    window.history.replaceState(null, "", "/");
  });
});
