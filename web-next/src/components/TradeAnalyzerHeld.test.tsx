import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TradeAnalyzerContent } from "./TradeAnalyzerContent";
import type { MyRosterResponse, RankedPlayer, TeamProfile } from "@/lib/api";
import { api } from "@/lib/api";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ isGuest: false }) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      postTradeAnalyzer: vi.fn(() => Promise.resolve({ ok: true, reason: "" })),
      searchLeaguePlayers: vi.fn(),
      recordTradeShare: vi.fn(() => Promise.resolve({})),
    },
  };
});

function player(id: string, name: string, score: number): RankedPlayer {
  return {
    player_id: id,
    name,
    position: "WR",
    team: "SF",
    age: 24,
    status: "Active",
    injury_status: null,
    tier: "starter",
    score,
    overall_rank: 10,
    position_rank: 4,
    rank_unavailable_reason: null,
    opportunity_label: null,
    overall_rating: 72,
  };
}

const MY_ROSTER: MyRosterResponse = { ok: true, roster: { roster_id: "1", players: ["mine"] }, reason: "" };
const ROSTERS = [
  { roster_id: "1", owner_id: "u1", players: ["mine"] },
  { roster_id: "2", owner_id: "u2", players: ["a2", "deep"] },
  { roster_id: "3", owner_id: "u3", players: ["a3"] },
];
const profile = (id: string, name: string): TeamProfile => ({ team_name: name, owner_name: name, username: name, avatar_id: "", avatar_url: "", roster_id: id, owner_id: `u${id}` });
const PROFILES: Record<string, TeamProfile> = { "2": profile("2", "Team Two"), "3": profile("3", "Team Three") };
const RANKINGS = [player("mine", "My Guy", 1000), player("a2", "Alpha Two", 900), player("a3", "Alpha Three", 800)];

function ui(over: Partial<React.ComponentProps<typeof TradeAnalyzerContent>> = {}) {
  return (
    <TradeAnalyzerContent
      leagueId="league-1"
      leagueName="Test League"
      myRoster={MY_ROSTER}
      rankings={RANKINGS}
      picks={[]}
      rosters={ROSTERS}
      teamProfiles={PROFILES}
      {...over}
    />
  );
}

function addReceive(...names: string[]) {
  fireEvent.click(screen.getByRole("button", { name: /^You receive/ }));
  const dialog = screen.getByRole("dialog");
  for (const name of names) fireEvent.click(within(dialog).getByRole("button", { name: `Add ${name}` }));
  fireEvent.click(within(dialog).getByRole("button", { name: /^(Add \d+ to trade|Update trade|Done)/ }));
}

afterEach(() => vi.clearAllMocks());

describe("Trade Analyzer: what the person built survives what changes under it", () => {
  it("a player found by search and picked is still added after the search is cleared", async () => {
    vi.mocked(api.searchLeaguePlayers).mockResolvedValue({ ok: true, players: [player("deep", "Deep Reserve", 50)] } as never);
    render(ui());
    fireEvent.click(screen.getByRole("button", { name: /^You receive/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Search players"), { target: { value: "deep" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Add Deep Reserve" }, { timeout: 2000 }));
    fireEvent.change(within(dialog).getByLabelText("Search players"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Add 1 to trade/ }));
    expect(screen.getByRole("button", { name: "Remove Deep Reserve" })).toBeInTheDocument();
  });

  it("changing the partner takes out what the new partner does not have and says so", () => {
    render(ui());
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
    addReceive("Alpha Two");
    expect(screen.getByRole("button", { name: "Remove Alpha Two" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "3" } });
    expect(screen.queryByRole("button", { name: "Remove Alpha Two" })).not.toBeInTheDocument();
    expect(screen.getByTestId("held-note")).toHaveTextContent("Taken out of this trade because they are not on Team Three's roster: Alpha Two.");
  });

  it("keeps assets from a partner when switching to Any team", () => {
    render(ui());
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
    addReceive("Alpha Two");
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "ALL" } });
    expect(screen.getByRole("button", { name: "Remove Alpha Two" })).toBeInTheDocument();
    expect(screen.queryByTestId("held-note")).not.toBeInTheDocument();
  });

  it("a new lens keeps the trade, takes the new values by id, and grades under that lens", async () => {
    const { rerender } = render(ui({ lens: "Dynasty" }));
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
    addReceive("Alpha Two");
    const repriced = [player("mine", "My Guy", 1000), player("a2", "Alpha Two", 321), player("a3", "Alpha Three", 800)];
    rerender(ui({ lens: "Non-Dynasty", rankings: repriced }));
    expect(screen.getByRole("button", { name: "Remove Alpha Two" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^You send/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add My Guy" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Add 1 to trade/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Analyze/ }));
    await waitFor(() => expect(api.postTradeAnalyzer).toHaveBeenCalled());
    expect(vi.mocked(api.postTradeAnalyzer).mock.calls[0][1]).toMatchObject({ lens: "Non-Dynasty", receivePlayerIds: ["a2"] });
  });

  it("rosters that did not load never read as players who left", () => {
    const { rerender } = render(ui());
    addReceive("Alpha Two");
    rerender(ui({ lens: "Non-Dynasty", rankings: [...RANKINGS], rosters: [] }));
    expect(screen.getByRole("button", { name: "Remove Alpha Two" })).toBeInTheDocument();
    expect(screen.queryByTestId("held-note")).not.toBeInTheDocument();
  });

  it("a player who left the partner's roster in the new read is taken out and named", () => {
    const { rerender } = render(ui());
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
    addReceive("Alpha Two");
    rerender(ui({ lens: "Non-Dynasty", rankings: [...RANKINGS], rosters: [ROSTERS[0], { roster_id: "2", owner_id: "u2", players: ["deep"] }, ROSTERS[2]] }));
    expect(screen.queryByRole("button", { name: "Remove Alpha Two" })).not.toBeInTheDocument();
    expect(screen.getByTestId("held-note")).toHaveTextContent("Taken out of this trade because the rosters changed: Alpha Two.");
  });
});
