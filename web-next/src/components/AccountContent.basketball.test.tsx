import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountContent } from "./AccountContent";
import { api } from "@/lib/api";
import { week } from "@/lib/basketballFixtures";

vi.mock("@/components/SavedLeaguesSection", () => ({ SavedLeaguesSection: () => null }));
vi.mock("@/components/NotificationControls", () => ({ NotificationControls: () => null }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, basketball: { getWeek: vi.fn() } } };
});

const getWeek = () => (api.basketball as unknown as { getWeek: ReturnType<typeof vi.fn> }).getWeek;

function renderAccount() {
  render(
    <AccountContent
      user={{ id: "u", email: "gm@example.com", entitlement: "free", sleeper_username: "", profile_status: "ok", league_cap: 1 } as never}
      communityOptedOut={false}
      onToggleCommunityOptOut={vi.fn()}
      pushCategories={{} as never}
      onTogglePushCategory={vi.fn()}
      referral={null}
      referralError={null}
      onRetryReferral={vi.fn()}
      onOpenBillingPortal={vi.fn()}
      onExportData={vi.fn()}
      onDeleteAccount={vi.fn()}
      onSignOut={vi.fn()}
    />,
  );
}

describe("Account basketball entry", () => {
  beforeEach(() => vi.clearAllMocks());

  it("has no entry point while the flag is off", async () => {
    getWeek().mockResolvedValue({ ok: false, reason: "not_available" });
    renderAccount();
    await waitFor(() => expect(getWeek()).toHaveBeenCalled());
    expect(screen.queryByTestId("basketball-entry")).toBeNull();
  });

  it("links to /basketball once the flag is on", async () => {
    getWeek().mockResolvedValue(week([]));
    renderAccount();
    const row = await screen.findByTestId("basketball-entry");
    expect(row).toHaveAttribute("href", "/basketball");
  });
});
