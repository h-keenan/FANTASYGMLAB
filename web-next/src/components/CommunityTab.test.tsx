import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommunityTab } from "./CommunityTab";
import { api } from "@/lib/api";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1" } }, loading: false }) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getCommunityTrades: vi.fn(),
      getCommunityPreferences: vi.fn(),
      updateCommunityPreferences: vi.fn(),
      getSharedCommunityTrades: vi.fn(),
    },
  };
});

const SWITCH = { name: "Show my trades in this feed" };

describe("CommunityTab opt-out", () => {
  beforeEach(() => {
    vi.mocked(api.getCommunityTrades).mockReset().mockResolvedValue({ ok: true, trades: [], reaction_emoji: [] });
    vi.mocked(api.getCommunityPreferences).mockReset().mockResolvedValue({ ok: true, opted_out: false });
    vi.mocked(api.getSharedCommunityTrades).mockReset().mockResolvedValue({ ok: true, available: false, trades: [] } as never);
    vi.mocked(api.updateCommunityPreferences).mockReset();
  });

  it("puts the switch back and says so when the change could not be saved", async () => {
    vi.mocked(api.updateCommunityPreferences).mockRejectedValue(new Error("offline"));
    render(<CommunityTab />);
    const toggle = await screen.findByRole("switch", SWITCH);
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);

    expect(await screen.findByText("Could not save that change, so it was set back. Try again.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("switch", SWITCH)).toBeChecked());
  });

  it("a failed read of the setting shows Try again, never the default", async () => {
    vi.mocked(api.getCommunityPreferences).mockRejectedValue(new Error("down"));
    render(<CommunityTab />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", SWITCH)).not.toBeInTheDocument();
  });

  it("a feed that could not be read shows Try again, not the empty copy", async () => {
    vi.mocked(api.getCommunityTrades).mockRejectedValue(new Error("unavailable"));
    render(<CommunityTab />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/No standout trades yet/)).not.toBeInTheDocument();
  });
});
