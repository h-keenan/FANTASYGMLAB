import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotificationControls } from "./NotificationControls";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  rows: [] as Array<{ league_id: string; league_name: string | null }>,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: mocks.rows, error: null }) }) }),
  },
}));
vi.mock("@/lib/api", () => ({
  api: {
    getNotificationPreferences: () => mocks.get(),
    updateNotificationPreferences: (patch: unknown) => mocks.update(patch),
  },
}));

function response(prefs: Record<string, unknown> = {}) {
  return {
    ok: true,
    categories: {},
    prefs: {
      quiet_hours_enabled: true,
      quiet_start: 22,
      quiet_end: 8,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      weekly_cap: null,
      league_overrides: {},
      category_modes: {},
      digest_hour: 8,
      critical_breaks_quiet: false,
      ...prefs,
    },
    default_weekly_cap: 4,
    cap_presets: [
      { key: "light", label: "Light", cap: 2 },
      { key: "standard", label: "Standard", cap: 4 },
      { key: "frequent", label: "Frequent", cap: 7 },
    ],
    critical_categories: ["injury", "lineup_lock", "trade_deadline"],
    league_modes: ["all", "critical", "mute"],
  };
}

describe("NotificationControls", () => {
  beforeEach(() => {
    mocks.rows = [
      { league_id: "L1", league_name: "Alpha" },
      { league_id: "L2", league_name: "Beta" },
    ];
    mocks.get.mockReset().mockResolvedValue(response());
    mocks.update.mockReset().mockImplementation((patch) => Promise.resolve(response(patch as Record<string, unknown>)));
  });

  it("says it could not load and offers Try again when the preferences cannot be read, then shows them", async () => {
    mocks.get.mockResolvedValueOnce({ ok: false });
    render(<NotificationControls />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("alert")).toHaveTextContent(/could not load/i);
    fireEvent.click(retry);
    expect(await screen.findByText("Quiet hours")).toBeInTheDocument();
  });

  it("says why when quiet hours would start and end at the same time", async () => {
    render(<NotificationControls />);
    const start = await screen.findByLabelText("Quiet hours start");
    fireEvent.change(start, { target: { value: "8" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/different start and end/i);
  });

  it("refreshes an old saved zone once when it differs from the browser's, and does not write when it matches", async () => {
    mocks.get.mockResolvedValue(response({ timezone: "Pacific/Honolulu" }));
    const { unmount } = render(<NotificationControls />);
    await screen.findByText("Quiet hours");
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
    unmount();
    mocks.update.mockClear();
    mocks.get.mockResolvedValue(response());
    render(<NotificationControls />);
    await screen.findByText("Quiet hours");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("says when the digest really comes when its hour falls inside quiet hours", async () => {
    mocks.get.mockResolvedValue(
      response({ quiet_end: 10, digest_hour: 8, category_modes: Object.fromEntries(["top_priority", "watch", "recap", "weekly_roundup", "team_situation"].map((c) => [c, "digest"])) }),
    );
    render(<NotificationControls />);
    expect(await screen.findByTestId("digest-delivery-note")).toHaveTextContent("Your quiet hours cover 8 AM, so it arrives around 10 AM instead.");
  });

  it("shows the server defaults: quiet hours on, Standard cap", async () => {
    render(<NotificationControls />);
    expect(await screen.findByText("Quiet hours")).toBeInTheDocument();
    expect(screen.getByLabelText("Quiet hours start")).toHaveValue("22");
    expect(screen.getByLabelText("Quiet hours end")).toHaveValue("8");
    expect(screen.getByRole("radio", { name: /Standard/ })).toHaveAttribute("aria-checked", "true");
  });

  it("saves a new cap preset", async () => {
    render(<NotificationControls />);
    fireEvent.click(await screen.findByRole("radio", { name: /Light/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ weekly_cap: 2 }));
  });

  it("turning the digest on batches only the non-urgent categories", async () => {
    render(<NotificationControls />);
    await screen.findByText("Batch non-urgent updates");
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(3); // quiet hours, urgent-through, digest
    fireEvent.click(switches[2]);
    await waitFor(() => expect(mocks.update).toHaveBeenCalled());
    const patch = mocks.update.mock.calls[0][0] as { category_modes: Record<string, string> };
    expect(patch.category_modes.watch).toBe("digest");
    expect(patch.category_modes.injury).toBeUndefined();
  });

  it("mutes one league and reverts the UI when the save fails", async () => {
    render(<NotificationControls />);
    const select = await screen.findByLabelText("Notifications for Alpha");
    fireEvent.change(select, { target: { value: "mute" } });
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ league_overrides: { L1: "mute" } }));

    mocks.update.mockResolvedValue({ ok: false });
    fireEvent.change(screen.getByLabelText("Notifications for Beta"), { target: { value: "critical" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
    expect(screen.getByLabelText("Notifications for Beta")).toHaveValue("all");
  });

  it("hides the per-league section for a single league", async () => {
    mocks.rows = [{ league_id: "L1", league_name: "Alpha" }];
    render(<NotificationControls />);
    await screen.findByText("Quiet hours");
    expect(screen.queryByText("Per league")).not.toBeInTheDocument();
  });
});
