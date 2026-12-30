import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { access_token: "tok" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session, loading: false }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackClientError: vi.fn() }));
vi.mock("@/lib/useDefaultLeague", () => ({ useDefaultLeague: () => ({ only: { leagueId: "l1", leagueName: "Test League" } }) }));
vi.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {}, api: { getNews: vi.fn(), getPlayerNews: vi.fn(), getLeagueAlerts: vi.fn() } }));
vi.mock("@/components/NewsContent", () => ({
  NewsContent: ({ alerts, alertsFailed, onRetryAlerts }: { alerts: { items: unknown[] } | null; alertsFailed: boolean; onRetryAlerts: () => void }) => (
    <button data-testid="news" data-failed={String(alertsFailed)} data-items={alerts ? alerts.items.length : "none"} onClick={onRetryAlerts} />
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

  it("shows plain words, not the browser's own error, when the feed fails", async () => {
    vi.mocked(api.getLeagueAlerts).mockResolvedValue({ ok: true, items: [] } as never);
    vi.mocked(api.getNews).mockRejectedValue(new Error("Failed to fetch"));
    render(<NewsPage />);
    await screen.findByText(/Couldn't connect/);
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  });
});
