import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AccountContent } from "./AccountContent";

vi.mock("@/components/SavedLeaguesSection", () => ({ SavedLeaguesSection: () => null }));
vi.mock("@/components/NotificationControls", () => ({ NotificationControls: () => null }));
import type { MeResponse, PushCategories } from "@/lib/api";

function user(overrides: Partial<MeResponse["user"]>): MeResponse["user"] {
  return {
    id: "user-1",
    email: "gm@example.com",
    entitlement: "free",
    sleeper_username: "",
    profile_status: "ok",
    league_cap: 1,
    ...overrides,
  };
}

const ALL_CATEGORIES_ON: PushCategories = {
  top_priority: true,
  watch: true,
  recap: true,
  injury: true,
  team_situation: true,
  trade_followup: true,
  lineup_lock: true,
  waiver_reminder: true,
  trade_deadline: true,
  weekly_roundup: true,
  sim_week_ready: false,
};

function renderContent(overrides: Partial<Parameters<typeof AccountContent>[0]> = {}) {
  const props: Parameters<typeof AccountContent>[0] = {
    user: user({}),
    communityOptedOut: false,
    onToggleCommunityOptOut: vi.fn(),
    pushCategories: ALL_CATEGORIES_ON,
    onTogglePushCategory: vi.fn(),
    referral: null,
    referralError: null,
    onRetryReferral: vi.fn(),
    onOpenBillingPortal: vi.fn().mockResolvedValue(undefined),
    onExportData: vi.fn().mockResolvedValue(undefined),
    onDeleteAccount: vi.fn().mockResolvedValue(undefined),
    onSignOut: vi.fn(),
    ...overrides,
  };
  render(<AccountContent {...props} />);
  return props;
}

describe("AccountContent", () => {
  it("shows identity: email, linked Sleeper username, and plan", () => {
    renderContent({ user: user({ email: "zach@example.com", sleeper_username: "zachgm", entitlement: "premium" }) });

    expect(screen.getByText("zach@example.com")).toBeInTheDocument();
    expect(screen.getByText("zachgm")).toBeInTheDocument();
    expect(screen.getByText("Pro")).toBeInTheDocument();
  });

  it("shows 'Not linked' when no Sleeper username is on the profile", () => {
    renderContent({ user: user({ sleeper_username: "" }) });
    expect(screen.getByText("Not linked")).toBeInTheDocument();
  });

  it("shows an Upgrade link (not Manage Billing) for a free account", () => {
    renderContent({ user: user({ entitlement: "free" }) });
    expect(screen.getByRole("link", { name: "Upgrade to Pro" })).toHaveAttribute("href", "/premium");
    expect(screen.queryByText("Manage Billing")).not.toBeInTheDocument();
  });

  it("shows the trial end date for a trialing account and hides a past one", () => {
    const future = new Date(Date.now() + 2 * 86400000).toISOString();
    renderContent({ user: user({ entitlement: "premium", trial_ends_at: future }) });
    expect(screen.getByText(/^Trial ends /)).toBeInTheDocument();
  });

  it("does not show a trial line when the end date has passed", () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    renderContent({ user: user({ entitlement: "premium", trial_ends_at: past }) });
    expect(screen.queryByText(/^Trial ends /)).not.toBeInTheDocument();
  });

  it("shows Manage Billing (not an upgrade link) for a premium account and opens the portal", () => {
    const onOpenBillingPortal = vi.fn().mockResolvedValue(undefined);
    renderContent({ user: user({ entitlement: "premium" }), onOpenBillingPortal });

    expect(screen.queryByRole("link", { name: "Upgrade to Pro" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manage Billing" }));
    expect(onOpenBillingPortal).toHaveBeenCalledTimes(1);
  });

  it("store subscribers get store links and an explanation, not the Stripe portal", () => {
    const onOpenBillingPortal = vi.fn().mockResolvedValue(undefined);
    renderContent({ user: user({ entitlement: "premium", billing_source: "store" }), onOpenBillingPortal });

    expect(screen.queryByRole("button", { name: "Manage Billing" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "App Store" })).toHaveAttribute("href", "https://apps.apple.com/account/subscriptions");
    expect(screen.getByRole("link", { name: "Google Play" })).toHaveAttribute("href", "https://play.google.com/store/account/subscriptions");
    expect(screen.getByText(/billed by the App Store or Google Play/)).toBeInTheDocument();
    expect(onOpenBillingPortal).not.toHaveBeenCalled();
  });

  it("unknown billing source keeps Manage Billing and adds a one-line note", () => {
    renderContent({ user: user({ entitlement: "premium", billing_source: "unknown" }) });
    expect(screen.getByRole("button", { name: "Manage Billing" })).toBeInTheDocument();
    expect(screen.getByText(/could not tell where you subscribed/)).toBeInTheDocument();
  });

  it("an unreadable plan offers Try again, which reads the account again", () => {
    const onRetryUser = vi.fn();
    renderContent({ user: user({ profile_status: "error" }), onRetryUser });
    expect(screen.getByText("We could not confirm your plan. Nothing has changed.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Upgrade to Pro" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetryUser).toHaveBeenCalledTimes(1);
  });

  it("offers density, theme and college football settings like the app", () => {
    renderContent({});
    expect(screen.getByRole("radiogroup", { name: "Density" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Night/ })).toBeInTheDocument();
    expect(screen.getByText("College football")).toBeInTheDocument();
  });

  it("shows the Social feed opt-out toggle and calls onToggleCommunityOptOut with the flipped value", () => {
    const onToggleCommunityOptOut = vi.fn();
    renderContent({ communityOptedOut: false, onToggleCommunityOptOut });

    const communityToggle = screen.getByRole("switch", { name: /Show my trades in the Social feed/ });
    expect(communityToggle).toHaveAttribute("aria-checked", "true");
    expect(communityToggle).toHaveTextContent("On");

    // Switching it off opts out (stored value stays opted_out = true).
    fireEvent.click(communityToggle);
    expect(onToggleCommunityOptOut).toHaveBeenCalledWith(true);
  });

  it("renders all 4 push notification category toggles and calls onTogglePushCategory per-category", () => {
    const onTogglePushCategory = vi.fn();
    renderContent({ pushCategories: { ...ALL_CATEGORIES_ON, injury: false }, onTogglePushCategory });

    expect(screen.getByText("Top Priority moves")).toBeInTheDocument();
    expect(screen.getByText("Watch items")).toBeInTheDocument();
    expect(screen.getByText("Weekly recaps")).toBeInTheDocument();
    expect(screen.getByText("Injury updates")).toBeInTheDocument();

    const injuryRow = screen.getByText("Injury updates").closest("[data-testid='list-row']");
    const injuryToggle = injuryRow?.querySelector('[role="switch"]');
    expect(injuryToggle).toHaveAttribute("aria-checked", "false");
    expect(injuryToggle).toHaveTextContent("Off");

    fireEvent.click(injuryToggle as Element);
    expect(onTogglePushCategory).toHaveBeenCalledWith("injury", true);
  });

  it("lists the Fantasy Sim leagues group only when the server sent its key, and toggles it", () => {
    renderContent({ pushCategories: ALL_CATEGORIES_ON });
    expect(screen.queryByText("Fantasy Sim leagues")).not.toBeInTheDocument();
    cleanup();
    const onTogglePushCategory = vi.fn();
    renderContent({ pushCategories: { ...ALL_CATEGORIES_ON, sim_leagues: true }, onTogglePushCategory });
    const row = screen.getByText("Fantasy Sim leagues").closest("[data-testid='list-row']");
    fireEvent.click(row?.querySelector('[role="switch"]') as Element);
    expect(onTogglePushCategory).toHaveBeenCalledWith("sim_leagues", false);
  });

  it("hides the push notifications block entirely when pushCategories is null", () => {
    renderContent({ pushCategories: null });
    expect(screen.queryByText("Push notifications")).not.toBeInTheDocument();
  });

  it("calls onExportData when Export my data is clicked", () => {
    const onExportData = vi.fn().mockResolvedValue(undefined);
    renderContent({ onExportData });

    fireEvent.click(screen.getByRole("button", { name: "Export my data" }));
    expect(onExportData).toHaveBeenCalledTimes(1);
  });

  it("calls onSignOut when Sign out is clicked", () => {
    const onSignOut = vi.fn();
    renderContent({ onSignOut });

    // Sign out is a quick confirm: the first tap only arms it ("Tap again to confirm").
    const button = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(button);
    expect(onSignOut).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("requires a second confirm click before calling onDeleteAccount, and Cancel backs out without calling it", async () => {
    const onDeleteAccount = vi.fn().mockResolvedValue(undefined);
    renderContent({ onDeleteAccount });

    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(onDeleteAccount).not.toHaveBeenCalled();
    // Deleting the account asks in a bottom pop-up (ConfirmInPlace mode="sheet"); its safe button is "Keep it".
    const dialog = screen.getByRole("dialog", { name: "Delete your account?" });
    expect(within(dialog).getByRole("button", { name: "Confirm delete" })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete your account?" })).not.toBeInTheDocument());
    expect(onDeleteAccount).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Delete your account?" })).getByRole("button", { name: "Confirm delete" }));
    expect(onDeleteAccount).toHaveBeenCalledTimes(1);
  });
});

describe("AccountContent replay tour", () => {
  it("opens the feature tour from Account without a preference write", () => {
    renderContent();
    fireEvent.click(screen.getByRole("button", { name: "Replay the tour" }));
    expect(document.querySelector("[data-onboarding-root]")).not.toBeNull();
    expect(screen.queryByText("How much dynasty experience do you have?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(document.querySelector("[data-onboarding-root]")).toBeNull();
  });
});

describe("AccountContent grouped layout", () => {
  it("leads with a profile header (avatar, name, plan badge) and groups settings under named headings", () => {
    renderContent({ user: user({ email: "gm@example.com", sleeper_username: "zachgm", entitlement: "premium" }) });
    const profile = screen.getByLabelText("Profile");
    expect(within(profile).getByText("zachgm")).toBeInTheDocument();
    expect(within(profile).getByText("Pro")).toBeInTheDocument();
    for (const name of ["Account", "Preferences", "Notifications", "Privacy & data", "Help & legal"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
  });

  it("keeps experience level, privacy, help and legal reachable", () => {
    renderContent({});
    expect(screen.getByText("Experience level")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/legal/privacy");
    expect(screen.getByTestId("help-link")).toBeInTheDocument();
  });
});

describe("Favorite team setting", () => {
  it("shows the saved team, lets anyone pick another with the same picker as sign-up, and remembers it", () => {
    window.localStorage.setItem("fgl:favorite-team:v1", "DET");
    renderContent({});
    const row = screen.getByText("Favorite team").closest("details") as HTMLElement;
    expect(within(row).getByText("Detroit Lions")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Kansas City Chiefs" }));
    expect(window.localStorage.getItem("fgl:favorite-team:v1")).toBe("KC");
    expect(within(row).getByText("Kansas City Chiefs", { selector: ".kit-row-value" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Kansas City Chiefs" })).toHaveAttribute("aria-pressed", "true");
    window.localStorage.clear();
  });

  it("says Not set when no team was picked", () => {
    window.localStorage.clear();
    renderContent({});
    const row = screen.getByText("Favorite team").closest("details") as HTMLElement;
    expect(within(row).getByText("Not set")).toBeInTheDocument();
  });
});

describe("a guest's Account page", () => {
  it("offers an account first and asks properly before the guest's leagues are lost", async () => {
    const onGuestLeave = vi.fn().mockResolvedValue(undefined);
    const props = renderContent({ guest: true, onGuestLeave });
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onGuestLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sign out and lose guest data" }));
    await waitFor(() => expect(onGuestLeave).toHaveBeenCalledWith("sign-out"));
    expect(props.onSignOut).not.toHaveBeenCalled();
  });

  it("a real account sees none of it", () => {
    renderContent();
    expect(screen.queryByRole("button", { name: "Create account" })).toBeNull();
  });
});
