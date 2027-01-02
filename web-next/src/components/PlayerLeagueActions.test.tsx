import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerLeagueActions, PlayerQuickActions, leagueStatusNote, usePlayerLeagueActions } from "./PlayerLeagueActions";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getMyRoster: vi.fn(),
      getLeagueRosters: vi.fn(),
      getLeagueTeamProfiles: vi.fn(),
      getGmTargets: vi.fn(),
      addGmTarget: vi.fn(),
      removeGmTarget: vi.fn(),
      setGmTargetUntouchable: vi.fn(),
    },
  };
});

type Args = { leagueId: string; leagueName: string; playerId: string; sourceSurface: string; hideAddToTrade?: boolean; showUntouchable?: boolean };

/** The Player card's one action row, with the status line the pop-up draws at the head of its Overview. */
function QuickActions(props: Args) {
  const m = usePlayerLeagueActions(props);
  const note = leagueStatusNote(m);
  return (
    <>
      {note ? <span data-testid="player-league-status">{note}</span> : null}
      <PlayerQuickActions m={m} compareHref="/c" fullHref="/f" />
    </>
  );
}

function renderActions(playerId: string, hideAddToTrade = false) {
  return render(<QuickActions leagueId="L1" leagueName="Dynasty Overlords" playerId={playerId} sourceSurface="player_quick_view" hideAddToTrade={hideAddToTrade} />);
}

/** The player page's row, with the league actions behind its "More actions" menu. */
function renderProfileRow(playerId: string) {
  return render(<PlayerLeagueActions leagueId="L1" leagueName="Dynasty Overlords" playerId={playerId} sourceSurface="player_profile" showUntouchable rowTrailing={null} />);
}
const menuItem = (name: string | RegExp) => screen.queryByRole("menuitem", { name });
async function openMore() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /More actions/ }));
  });
}

describe("PlayerLeagueActions", () => {
  beforeEach(() => {
    vi.mocked(api.getMyRoster).mockReset();
    vi.mocked(api.getLeagueRosters).mockReset();
    vi.mocked(api.getLeagueRosters).mockResolvedValue({
      ok: true,
      rosters: [
        { roster_id: 1, players: ["mine-1"] },
        { roster_id: 2, players: ["other-1"] },
      ],
    });
    vi.mocked(api.getLeagueTeamProfiles).mockReset();
    vi.mocked(api.getLeagueTeamProfiles).mockResolvedValue({
      ok: true,
      profiles: {
        u2: { team_name: "Rival GM", owner_name: "", username: "", avatar_id: "", avatar_url: "", roster_id: 2, owner_id: "u2" },
      },
    });
    vi.mocked(api.getGmTargets).mockReset();
    vi.mocked(api.addGmTarget).mockReset();
    vi.mocked(api.removeGmTarget).mockReset();
    vi.mocked(api.setGmTargetUntouchable).mockReset();
    vi.mocked(api.getMyRoster).mockResolvedValue({ ok: true, roster: { roster_id: 1, players: ["mine-1"] }, reason: "" });
    vi.mocked(api.getGmTargets).mockResolvedValue({ ok: true, targets: [] });
  });

  it("says which team holds a player who is not on my roster", async () => {
    renderActions("other-1");
    await act(async () => {});
    expect(screen.getByTestId("player-league-status")).toHaveTextContent("On Rival GM");
  });

  it("says Free agent when no roster holds the player", async () => {
    renderActions("nobody-has-me");
    await act(async () => {});
    expect(screen.getByTestId("player-league-status")).toHaveTextContent("Free agent in your league");
  });

  it("shows no status for my own player", async () => {
    renderActions("mine-1");
    await act(async () => {});
    expect(screen.queryByTestId("player-league-status")).toBeNull();
  });

  it("links Add to Trade to the analyzer with this player", async () => {
    renderActions("other-1");
    await act(async () => {});
    await openMore();
    expect(menuItem("Add to Trade")).toHaveAttribute("href", "/trade-analyzer/L1?name=Dynasty+Overlords&playerId=other-1");
  });

  it("shows no Add to Trade for a free agent or before ownership is known", async () => {
    renderActions("free-1");
    expect(screen.queryByRole("link", { name: "Add to Trade" })).toBeNull();
    await act(async () => {});
    await openMore();
    expect(menuItem("Add to Trade")).toBeNull();
  });

  it("hides Add to Trade when opened inside the Trade Analyzer", async () => {
    renderActions("other-1", true);
    await act(async () => {});
    await openMore();
    expect(menuItem("Add to Trade")).toBeNull();
  });

  it("shows nothing when my-roster fails, and my players only when /rosters fails", async () => {
    vi.mocked(api.getMyRoster).mockResolvedValue({ ok: false, roster: null, reason: "no_roster" });
    const { unmount } = renderActions("other-1");
    await act(async () => {});
    await openMore();
    expect(menuItem("Add to Trade")).toBeNull();
    unmount();
    vi.mocked(api.getMyRoster).mockResolvedValue({ ok: true, roster: { roster_id: 1, players: ["mine-1"] }, reason: "" });
    vi.mocked(api.getLeagueRosters).mockRejectedValue(new Error("down"));
    renderActions("mine-1");
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Add to Trade" })).toBeInTheDocument();
  });

  it("offers one primary Build an offer for a player on another team, linking to the builder", async () => {
    renderActions("other-1");
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Build an offer" })).toHaveAttribute(
      "href",
      "/trade-offer/L1?name=Dynasty+Overlords&playerId=other-1",
    );
  });

  it("makes only the first trade action the main button, Compare second, and puts the rest behind the one menu", async () => {
    renderActions("other-1");
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Build an offer" }).className).toContain("btn-primary");
    expect(screen.getByRole("link", { name: "Compare" })).toHaveAttribute("href", "/c");
    expect(screen.getByRole("link", { name: "Compare" }).className).toContain("btn-secondary");
    expect(screen.queryByRole("link", { name: "Add to Trade" })).toBeNull(); // not drawn twice
    await openMore();
    expect(menuItem("Full page")).toHaveAttribute("href", "/f");
    expect(menuItem("Add to Trade")).toBeInTheDocument();
    expect(menuItem("Add to Watchlist")).toBeInTheDocument();
  });

  it("a free agent gets View on Waivers as the main button under the green note, and keeps Add to Trade", async () => {
    renderActions("free-1");
    await act(async () => {});
    expect(screen.getByRole("link", { name: "View on Waivers" }).className).toContain("btn-primary");
    expect(screen.getByTestId("player-league-status")).toHaveTextContent("Free agent in your league");
    await openMore();
    expect(menuItem("Add to Watchlist")).toBeInTheDocument();
  });

  it("has no main button when there is no main action, but Compare and the menu stay", async () => {
    vi.mocked(api.getMyRoster).mockRejectedValue(new Error("offline"));
    renderActions("other-1");
    await act(async () => {});
    expect(document.querySelector(".btn-primary")).toBeNull();
    expect(screen.getByRole("link", { name: "Compare" })).toBeInTheDocument();
    await openMore();
    expect(menuItem("Full page")).toBeInTheDocument();
  });

  it("never offers Build an offer for my own player, a free agent, before ownership is known, or inside the Analyzer", async () => {
    const { unmount } = renderActions("other-1");
    expect(screen.queryByRole("link", { name: "Build an offer" })).toBeNull();
    await act(async () => {});
    unmount();
    renderActions("mine-1");
    await act(async () => {});
    expect(screen.queryByRole("link", { name: "Build an offer" })).toBeNull();
    cleanup();
    renderActions("free-1");
    await act(async () => {});
    expect(screen.queryByRole("link", { name: "Build an offer" })).toBeNull();
    cleanup();
    renderActions("other-1", true);
    await act(async () => {});
    expect(screen.queryByRole("link", { name: "Build an offer" })).toBeNull();
  });

  it("offers Find trades (not Watchlist) for a player on my roster", async () => {
    renderActions("mine-1");
    await act(async () => {});
    await openMore();
    expect(menuItem("Find trades")).toHaveAttribute("href", "/trade-finder/L1?name=Dynasty+Overlords&playerId=mine-1");
    expect(menuItem(/Watchlist/)).toBeNull();
    expect(api.getGmTargets).not.toHaveBeenCalled();
  });

  it("offers Add to Watchlist (not Find trades) for someone else's player, and toggles it", async () => {
    vi.mocked(api.addGmTarget).mockResolvedValue({ ok: true, reason: "" });
    vi.mocked(api.removeGmTarget).mockResolvedValue({ ok: true, reason: "" });
    renderActions("other-1");
    await act(async () => {});
    await openMore();
    expect(menuItem("Find trades")).toBeNull();

    await act(async () => {
      fireEvent.click(menuItem("Add to Watchlist")!);
    });
    expect(api.addGmTarget).toHaveBeenCalledWith("L1", "other-1", "player_quick_view");
    await openMore();
    expect(menuItem("Remove from Watchlist")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(menuItem("Remove from Watchlist")!);
    });
    expect(api.removeGmTarget).toHaveBeenCalledWith("L1", "other-1");
    await openMore();
    expect(menuItem("Add to Watchlist")).toBeInTheDocument();
  });

  it("shows an already-watched player as Remove from Watchlist", async () => {
    vi.mocked(api.getGmTargets).mockResolvedValue({
      ok: true,
      targets: [{ player_id: "other-1", source_surface: "gm_targets", created_at: null, untouchable: false }],
    });
    renderActions("other-1");
    await act(async () => {});
    await openMore();
    expect(menuItem("Remove from Watchlist")).toBeInTheDocument();
  });

  it("explains a full Watchlist list", async () => {
    vi.mocked(api.addGmTarget).mockResolvedValue({ ok: false, reason: "at_cap", cap: 25 });
    renderActions("other-1");
    await act(async () => {});
    await openMore();
    await act(async () => {
      fireEvent.click(menuItem("Add to Watchlist")!);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Watchlist is full (25). Remove a target before adding another.");
    await openMore();
    expect(menuItem("Add to Watchlist")).toBeInTheDocument();
  });

  it("shows no trade actions when the roster can't be loaded", async () => {
    vi.mocked(api.getMyRoster).mockRejectedValue(new Error("offline"));
    renderActions("other-1");
    await act(async () => {});
    expect(screen.queryByRole("link", { name: "Add to Trade" })).toBeNull();
    await openMore();
    expect(menuItem("Find trades")).toBeNull();
    expect(menuItem(/Watchlist/)).toBeNull();
  });

  describe("untouchable lock (player page only)", () => {
    const watched = (untouchable: boolean) => vi.mocked(api.getGmTargets).mockResolvedValue({ ok: true, targets: [{ player_id: "other-1", source_surface: "x", created_at: null, untouchable }] });
    const item = (name: string) => screen.getByRole("menuitem", { name });

    it("is not on the quick view, and not offered while not watching", async () => {
      watched(true);
      const { unmount } = renderActions("other-1");
      await act(async () => {});
      expect(screen.queryByText(/untouchable/i)).toBeNull();
      unmount();
      vi.mocked(api.getGmTargets).mockResolvedValue({ ok: true, targets: [] });
      renderProfileRow("other-1");
      await act(async () => {});
      await openMore();
      expect(screen.queryByRole("menuitem", { name: /untouchable/i })).toBeNull();
    });

    it("marks and unmarks with the shared API and shows the saved state", async () => {
      watched(true);
      vi.mocked(api.setGmTargetUntouchable).mockResolvedValue({ ok: true, reason: "" });
      renderProfileRow("other-1");
      await act(async () => {});
      await openMore();
      await act(async () => {
        fireEvent.click(item("Unmark untouchable"));
      });
      expect(api.setGmTargetUntouchable).toHaveBeenCalledWith("L1", "other-1", false);
      await openMore();
      expect(item("Mark untouchable")).toBeInTheDocument();
    });

    it("ignores a second tap while the first is saving", async () => {
      watched(false);
      let finish: (v: Awaited<ReturnType<typeof api.setGmTargetUntouchable>>) => void = () => undefined;
      vi.mocked(api.setGmTargetUntouchable).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
      renderProfileRow("other-1");
      await act(async () => {});
      await openMore();
      const mark = item("Mark untouchable");
      await act(async () => {
        fireEvent.click(mark);
        fireEvent.click(mark);
      });
      expect(api.setGmTargetUntouchable).toHaveBeenCalledTimes(1);
      await act(async () => finish({ ok: true, reason: "" }));
      await openMore();
      expect(item("Unmark untouchable")).toBeInTheDocument();
    });

    it("puts the flag back and says so when saving fails", async () => {
      watched(false);
      vi.mocked(api.setGmTargetUntouchable).mockRejectedValue(new Error("down"));
      renderProfileRow("other-1");
      await act(async () => {});
      await openMore();
      await act(async () => {
        fireEvent.click(item("Mark untouchable"));
      });
      await openMore();
      expect(item("Mark untouchable")).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Could not update untouchable");
    });

    it("reads the flag again when the tab comes back after a change in GM Plan", async () => {
      watched(false);
      renderProfileRow("other-1");
      await act(async () => {});
      watched(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await openMore();
      expect(item("Unmark untouchable")).toBeInTheDocument();
    });
  });
});

describe("Player card actions for an imported league", () => {
  it("offers Add to Trade but not Build an offer or Find trades, which have no page for that league", async () => {
    vi.mocked(api.getMyRoster).mockResolvedValue({ ok: true, roster: { roster_id: 1, players: ["mine-1"] }, reason: "" });
    vi.mocked(api.getLeagueRosters).mockResolvedValue({ ok: true, rosters: [{ roster_id: 1, players: ["mine-1"] }, { roster_id: 2, players: ["other-1"] }] });
    vi.mocked(api.getLeagueTeamProfiles).mockResolvedValue({ ok: true, profiles: {} });
    vi.mocked(api.getGmTargets).mockResolvedValue({ ok: true, targets: [] });
    render(<QuickActions leagueId="espn:42654852:2026" leagueName="FFLR" playerId="other-1" sourceSurface="player_quick_view" hideAddToTrade={false} showUntouchable={false} />);
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Add to Trade" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Build an offer" })).toBeNull();
    await openMore();
    expect(menuItem("Find trades")).toBeNull();
  });
});
