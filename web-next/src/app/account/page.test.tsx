import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AccountPage from "./page";
import { useAuth } from "@/context/AuthContext";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/components/SavedLeaguesSection", () => ({ SavedLeaguesSection: () => null }));
vi.mock("@/components/NotificationControls", () => ({ NotificationControls: () => null }));
vi.mock("@/components/WebPushToggle", () => ({ WebPushToggle: () => null }));
vi.mock("@/components/GuillotineCard", () => ({ LeagueTypeControl: () => null, useGuillotineState: () => ({ data: null }) }));

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  getCommunityPreferences: vi.fn(),
  getPushPreferences: vi.fn(),
  getMyReferralCode: vi.fn(),
  updateCommunityPreferences: vi.fn(),
  updatePushPreference: vi.fn(),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...api } };
});

const ME = { user: { id: "u1", email: "gm@example.com", entitlement: "free", sleeper_username: "", profile_status: "ok", league_cap: 1 } };
const CATEGORIES = { top_priority: true, watch: true, recap: true, injury: true, team_situation: true, trade_followup: true, lineup_lock: true, waiver_reminder: true, trade_deadline: true, weekly_roundup: true, sim_week_ready: false };

describe("Account page loads its parts independently", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u1" } }, loading: false, signOut: vi.fn(), deleteAccount: vi.fn() } as unknown as ReturnType<typeof useAuth>);
    api.getMe.mockReset().mockResolvedValue(ME);
    api.getCommunityPreferences.mockReset().mockResolvedValue({ opted_out: false });
    api.getPushPreferences.mockReset().mockResolvedValue({ categories: CATEGORIES });
    api.getMyReferralCode.mockReset().mockResolvedValue(null);
    api.updateCommunityPreferences.mockReset();
  });

  it("a failed community read leaves the page, Sign out and Delete account in place, with its own Try again", async () => {
    api.getCommunityPreferences.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ opted_out: false });
    render(<AccountPage />);
    expect(await screen.findByTestId("account-profile")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Show my trades in the Community Trade Feed" })).toBeInTheDocument());
  });

  it("a failed account read still offers Sign out and Delete account, and Try again brings the details back", async () => {
    api.getMe.mockRejectedValueOnce(new Error("Could not load your account.")).mockResolvedValue(ME);
    render(<AccountPage />);
    expect(await screen.findByTestId("account-details-failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("account-profile")).toBeInTheDocument();
  });

  it("a toggle that fails to save goes back and says so", async () => {
    api.updateCommunityPreferences.mockRejectedValue(new Error("nope"));
    render(<AccountPage />);
    const toggle = await screen.findByRole("switch", { name: "Show my trades in the Community Trade Feed" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(await screen.findByText(/set back/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("switch", { name: "Show my trades in the Community Trade Feed" })).toHaveAttribute("aria-checked", "true"));
  });
  it("a fresh read replaces an earlier optimistic toggle instead of being masked by it", async () => {
    api.updateCommunityPreferences.mockResolvedValue({ ok: true });
    const { rerender } = render(<AccountPage />);
    const toggle = await screen.findByRole("switch", { name: "Show my trades in the Community Trade Feed" });
    fireEvent.click(toggle); // shows nothing -> switch goes off, saved
    await waitFor(() => expect(screen.getByRole("switch", { name: "Show my trades in the Community Trade Feed" })).toHaveAttribute("aria-checked", "false"));
    // Another sign-in reads again; the server says shown, and that is what the switch must show.
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u2" } }, loading: false, signOut: vi.fn(), deleteAccount: vi.fn() } as unknown as ReturnType<typeof useAuth>);
    rerender(<AccountPage />);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Show my trades in the Community Trade Feed" })).toHaveAttribute("aria-checked", "true"));
  });
});
