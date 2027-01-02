import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DraftRoom, RoomPlayer, RoomPick, RoomTeam } from "@/lib/simLeagueDraft";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getLeagueDraft: vi.fn(),
  pollLeagueDraft: vi.fn(),
  leagueDraftPick: vi.fn(),
  leagueDraftQueue: vi.fn(),
  leagueDraftAuto: vi.fn(),
  leagueDraftCommand: vi.fn(),
  getLeagueDraftOptions: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

vi.mock("@/components/SimLeagueGame", () => ({
  SimLeagueScreens: ({ id, screen, draftTrade }: { id: string; screen: string; draftTrade?: { onClock: boolean; clockLine: string | null } }) => (
    <div data-testid="league-draft-trade-host" data-id={id} data-screen={screen} data-onclock={String(draftTrade?.onClock)} data-clock={draftTrade?.clockLine ?? ""} />
  ),
}));

import { SimLeagueDraft } from "./SimLeagueDraft";

const player = (id: string, name: string, pos: RoomPlayer["pos"] = "RB", extra: Partial<RoomPlayer> = {}): RoomPlayer => ({ id, name, pos, team: "AAA", age: 24, projection: 11, bye_week: 7, fits: true, ...extra });
const team = (id: string, name: string, extra: Partial<RoomTeam> = {}): RoomTeam => ({ team_id: id, name, is_you: false, is_person: true, is_ai: false, label: null, here: true, auto: false, picks_made: 0, ...extra });
const NOW = Math.floor(Date.now() / 1000);

function room(over: Partial<DraftRoom> = {}): DraftRoom {
  const picks: RoomPick[] = [{ n: 1, round: 1, pick_in_round: 1, team_id: "a", player: player("p1", "Jordan Vale"), auto: false, value_over_adp: 2 }];
  return {
    ok: true,
    reason: "",
    state: "live",
    opened: true,
    seq: 4,
    picks_made: 1,
    picks_total: 6,
    clock: { pick: 2, round: 1, pick_in_round: 2, team_id: "b", ends_at: NOW + 60, ends_at_iso: null, seconds_left: 60, paused_seconds_left: null, seconds: 90, time_added: false, short_clock: false },
    now: NOW,
    draft: { seconds: 90, start_at: "2027-08-29T00:00:00Z", start_text: "Saturday, Aug 28 at 8:00 PM ET", text: "Live draft", slots: ["RB", "WR"] as never, rounds: 2, roster_limit: 4, bench: 2 },
    teams: [team("a", "Harbor Hawks"), team("b", "Night Owls", { is_you: true }), team("c", "Empty Seat", { is_ai: true, is_person: false, label: "AI GM", here: null })],
    order: [{ pick: 1, team_id: "a", name: "Harbor Hawks" }, { pick: 2, team_id: "b", name: "Night Owls" }, { pick: 3, team_id: "c", name: "Empty Seat" }],
    picks,
    next: [],
    you: { team_id: "b", auto: false, missed_in_a_row: 0, on_the_clock: true, roster: [], counts: {}, needs: ["RB"], flex_open: 0 },
    my_queue: [],
    best: { items: [player("p9", "Casey Runner"), player("p8", "Drew Catcher", "WR")], total: 40, page: 1, page_size: 5 },
    commissioner: { is_host: false, can: { pause: false, resume: false, undo: false, add_time: false, start_now: false, settings: false } },
    league_started: false,
    ...over,
  };
}


beforeEach(() => {
  vi.clearAllMocks();
  apiMock.pollLeagueDraft.mockResolvedValue({ ok: true, reason: "", state: "live", seq: 4, now: NOW, changed: false });
  apiMock.leagueDraftQueue.mockResolvedValue({ ok: true, reason: "" });
});

describe("the league draft's Trade tab", () => {
  it("mounts the solo trade panel on the league's own routes when the room has trading, and keeps it mounted after you leave the tab", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room({ trade: { open: true } }));
    render(<SimLeagueDraft id="lg1" />);
    await screen.findByText("You're on the clock");
    expect(screen.queryByTestId("league-draft-trade-host")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Trade/ }));
    const host = await screen.findByTestId("league-draft-trade-host");
    expect(host.getAttribute("data-screen")).toBe("draft");
    expect(host.getAttribute("data-id")).toBe("lg1");
    expect(host.getAttribute("data-onclock")).toBe("true");
    expect(host.getAttribute("data-clock")).toMatch(/^You are on the clock \d\d:\d\d$/);
    fireEvent.click(screen.getByRole("tab", { name: /Clock/ }));
    expect(screen.getByTestId("league-draft-trade-host")).toBeInTheDocument();
  });

  it("has no Trade tab in a room that does not trade (a real NFL league, or an older league)", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    render(<SimLeagueDraft id="lg1" />);
    await screen.findByText("You're on the clock");
    expect(screen.queryByRole("tab", { name: /Trade/ })).toBeNull();
  });
});
