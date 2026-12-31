import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SOLO_CAPS, type SimCaps } from "@/lib/simSource";
import type { SimGame, SimTradeSeed } from "@/lib/simGame";
import type { TradeCentre, TradeOffer } from "@/lib/simFriendTrades";

const apiMock = vi.hoisted(() => ({
  getSimInbox: vi.fn(),
  respondSimInbox: vi.fn(),
  getSimLeagueRosters: vi.fn(),
  getSimGameTeam: vi.fn(),
  previewSimTrade: vi.fn(),
  sendSimTrade: vi.fn(),
  getSimBlock: vi.fn(),
  putSimBlock: vi.fn(),
  getLeagueTrades: vi.fn(),
  tradeAction: vi.fn(),
  getSimPicks: vi.fn(),
  getSimLineup: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimTradesTab } from "./SimGameTrades";
import type { SimCtx } from "./SimGameParts";

const LEAGUE_CAPS: SimCaps = { ...SOLO_CAPS, kind: "league", can_advance: false, can_undo: false, can_skip: false, can_revert: false, can_auto_manage: false, people_trades: true, ai_trades: true, block: true };

const player = (id: string, name: string, pos = "WR") =>
  ({ id, name, pos, team: "KC", age: 25, adp: null, projection: 11.2, floor: 5, ceiling: 18, status: "healthy", out_weeks: 0, grade: "B", headshot_id: null, squad: "roster", owner: { type: "ai", team_id: "9", name: "x" } }) as never;

const mine = [player("m1", "Mina Mine"), player("m2", "Moe Mine", "RB")];
const aiRoster = [player("a1", "Ari Aitch"), player("a2", "Abe Aitch", "RB")];
const personRoster = [player("p1", "Pia Person"), player("p2", "Pat Person", "TE")];

const team = (id: string, name: string, players: unknown[], over: Record<string, unknown> = {}) => ({
  team_id: id,
  name,
  is_you: false,
  persona: { id: "x", label: "Balanced", blurb: "" },
  record: { wins: 1, losses: 1, ties: 0, pf: 100, pa: 90 },
  power_rank: 2,
  avg_age: 26,
  roster_size: 2,
  positions: [],
  strengths: [],
  needs: [],
  surplus: [],
  top_assets: players,
  players,
  ...over,
});

const ROSTERS = {
  ok: true,
  reason: "",
  teams: [team("1", "My Team", mine, { is_you: true, power_rank: 1 }), team("2", "Wolves", aiRoster), team("3", "Pine Ridge", personRoster)],
};

const game = {
  id: "league:L1",
  status: "in_season",
  week: 3,
  phase: "regular",
  can_trade: true,
  you: { team_id: "1", name: "My Team" },
  settings: { slots: ["QB", "RB", "WR", "TE", "FLEX"], roster_limit: 6, limit_v: 0, block_v: 1, kd_v: 1, start_year: 2027 },
  pending: { inbox: 0 },
} as unknown as SimGame;

const centreOffer = (over: Partial<TradeOffer> = {}): TradeOffer =>
  ({
    id: "o1",
    status: "declined",
    direction: "outgoing",
    week: 3,
    from_team: { team_id: "1", name: "My Team", is_ai: false },
    to_team: { team_id: "2", name: "Wolves", is_ai: true },
    give: [],
    get: [],
    from_drops: [],
    to_drops: [],
    counter_of: null,
    countered_by: null,
    created_at: "2027-01-01T10:00:00Z",
    closed_at: "2027-01-01T12:00:00Z",
    fair: { read: "even", favors_team_id: null, text: "About even." },
    closed_reason: "declined",
    closed_text: "They are set at wide receiver.",
    can: { accept: false, decline: false, counter: false, cancel: false, approve: false, veto: false },
    ...over,
  }) as TradeOffer;

const centre = (over: Partial<TradeCentre> = {}): TradeCentre =>
  ({
    ok: true,
    reason: "",
    week: 3,
    open: true,
    closed: null,
    closed_text: "",
    rules: { deadline: { current: 10, text: "After week 10", locked: true }, review: { current: "none", text: "Nobody reviews trades", auto_hours: null, locked: true } },
    limits: { open_per_person: 6, open_per_pair: 2, offers_per_week: 10, assets_per_side: 4, drops_max: 3, expires_after_games: 1 },
    paused: false,
    next_due_at: null,
    is_commissioner: false,
    you: { team_id: "1", team_name: "My Team", roster: null },
    partners: [
      { team_id: "2", name: "Wolves", is_ai: true, is_commissioner: false, open_between: 0 },
      { team_id: "3", name: "Pine Ridge", is_ai: false, is_commissioner: false, open_between: 0 },
    ],
    partner: null,
    incoming: [],
    outgoing: [],
    waiting: [],
    recent: [],
    league: [],
    counters: { incoming: 0, outgoing: 0, waiting: 0 },
    ...over,
  }) as TradeCentre;

function ctxOf(over: Partial<SimCtx> = {}): SimCtx {
  return {
    gameId: "league:L1",
    game,
    caps: LEAGUE_CAPS,
    preview: null,
    call: async (fn: () => Promise<{ reason?: string; message?: string }>) => {
      const body = await fn();
      if (body.reason) {
        notify(body.message ?? body.reason, "warning");
        return null;
      }
      return body;
    },
    setGame: vi.fn(),
    reloadGame: vi.fn(),
    notify,
    tick: 0,
    bump: vi.fn(),
    openPlayer: vi.fn(),
    openTeam: vi.fn(),
    openPick: vi.fn(),
    ...over,
  } as unknown as SimCtx;
}
const notify = vi.fn();

const FILL: SimTradeSeed = { partner: "2", fill: { give: ["m1"], get: ["a1"] } };
const FILL_PERSON: SimTradeSeed = { partner: "3", fill: { give: ["m1"], get: ["p1"] } };

const AI_VERDICT = { decision: "accept", reason_code: "fair", reason: "That works for us.", chips: [], counter: null, counter_note: null, counter_delta: null };
const queued = (over: Record<string, unknown> = {}) => ({ trade_id: "t9", status: "open", duplicate: false, to_ai: true, answer_by: "2027-01-05T15:10:00Z", paused: false, answer_text: "The AI team answers within a day, and always before the next game. You will see the answer here.", expires_after_week: 3, ...over });

// The host clears the seed once the builder has used it, as the league page and the solo game both do.
function Host({ ctx, first }: { ctx: SimCtx; first: SimTradeSeed | null }) {
  const [seed, setSeed] = useState(first);
  return <SimTradesTab ctx={ctx} seed={seed} onSeedUsed={() => setSeed(null)} />;
}

function show(ctx: SimCtx, seed: SimTradeSeed | null = null) {
  return render(<Host ctx={ctx} first={seed} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [], outgoing: [] });
  apiMock.getSimLeagueRosters.mockResolvedValue(ROSTERS);
  apiMock.getSimGameTeam.mockImplementation(async (_g: string, id: string) => ({ ok: true, reason: "", players: id === "1" ? mine : id === "2" ? aiRoster : personRoster, ir: [], taxi: [] }));
  apiMock.getSimBlock.mockResolvedValue({ ok: true, reason: "", enabled: true, mine: [], league: [], max_items: 8, offers_from_block: 0 });
  apiMock.getLeagueTrades.mockResolvedValue(centre());
  apiMock.getSimPicks.mockResolvedValue({ ok: true, reason: "" });
  apiMock.getSimLineup.mockResolvedValue({ week: 3 });
});

describe("a league on the solo trades screen: an offer to an AI team", () => {
  it("previews the AI's verdict, sends the offer, and says when the answer comes", async () => {
    apiMock.previewSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, verdict: AI_VERDICT, fair: { read: "even", favors_team_id: null, text: "About even." }, needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] }, answer: { expected_hours: { min: 1, max: 8 }, text: "The AI team answers within a day." } });
    apiMock.sendSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, queued: queued() });
    show(ctxOf(), FILL);
    expect(await screen.findByTestId("trade-verdict")).toHaveTextContent("That works for us.");
    expect(screen.getByTestId("trade-answer-note")).toHaveTextContent("The real answer comes later");
    expect(screen.getByText("AI")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Send offer" }));
    const sent = await screen.findByTestId("trades-sent");
    expect(sent).toHaveTextContent("Offer sent to Wolves.");
    expect(sent).toHaveTextContent("They answer by");
    expect(sent).toHaveTextContent("The AI team answers within a day");
    expect(apiMock.sendSimTrade).toHaveBeenCalledWith("league:L1", { partner: "2", give: ["m1"], get: ["a1"] });
    expect(apiMock.sendSimTrade.mock.calls[0][1]).not.toHaveProperty("drops");
  });

  it("says the league is paused instead of a time", async () => {
    apiMock.previewSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, verdict: AI_VERDICT, fair: { read: "even", favors_team_id: null, text: "x" }, needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] } });
    apiMock.sendSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, queued: queued({ answer_by: null, paused: true }) });
    show(ctxOf(), FILL);
    fireEvent.click(await screen.findByRole("button", { name: "Send offer" }));
    expect(await screen.findByTestId("trades-sent")).toHaveTextContent("The league is paused, so the answer comes after games start again.");
  });

  it("lets the person use the AI's counter as their offer and never sends it for them", async () => {
    apiMock.previewSimTrade.mockResolvedValue({
      ok: true,
      reason: "",
      executed: false,
      verdict: { decision: "counter", reason: "Close, but we want a bit more.", chips: [], counter: { give: [mine[0], mine[1]], get: [aiRoster[0]] }, counter_note: "We asked for Moe Mine.", counter_delta: null },
      fair: { read: "leans", favors_team_id: "2", text: "Leans their way." },
      needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] },
    });
    show(ctxOf(), FILL);
    fireEvent.click(await screen.findByRole("button", { name: "Use their counter" }));
    await waitFor(() => expect(apiMock.previewSimTrade).toHaveBeenLastCalledWith("league:L1", { partner: "2", give: ["m1", "m2"], get: ["a1"] }));
    expect(apiMock.sendSimTrade).not.toHaveBeenCalled();
  });
});

describe("a league on the solo trades screen: an offer to a person", () => {
  it("shows the fairness read only, never a verdict, and sends with the person's own answer time left out", async () => {
    apiMock.previewSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, trade: null, verdict: null, fair: { read: "even", favors_team_id: null, text: "About even for both sides." }, needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] } });
    apiMock.sendSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, queued: queued({ to_ai: false, answer_by: null, answer_text: "" }) });
    show(ctxOf(), FILL_PERSON);
    expect(await screen.findByTestId("trade-fair")).toHaveTextContent("About even for both sides.");
    expect(screen.getByTestId("trade-fair")).toHaveTextContent("Only they can say yes or no");
    expect(screen.queryByTestId("trade-verdict")).toBeNull();
    expect(screen.queryByTestId("trade-verdict-failed")).toBeNull();
    expect(screen.queryByText("AI")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Send offer" }));
    const sent = await screen.findByTestId("trades-sent");
    expect(sent).toHaveTextContent("Offer sent to Pine Ridge.");
    expect(sent).not.toHaveTextContent("They answer by");
  });

  it("asks who to drop when the offer leaves the roster over the limit, and sends the drop with it", async () => {
    apiMock.previewSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, verdict: null, fair: { read: "even", favors_team_id: null, text: "Even." }, needs: { team_id: "1", drops_needed: 1, over_by: 1, must_drop_positions: [] } });
    apiMock.sendSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, queued: queued({ to_ai: false }) });
    show(ctxOf(), { partner: "3", fill: { give: ["m1"], get: ["p1", "p2"] } });
    const picker = await screen.findByTestId("trade-drops");
    expect(picker).toHaveTextContent("Pick 1 player to drop");
    expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
    fireEvent.click(within(picker).getAllByRole("button", { name: "Drop" })[0]);
    const send = screen.getByRole("button", { name: "Send offer" });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await screen.findByTestId("trades-sent");
    expect(apiMock.sendSimTrade.mock.calls[0][1]).toMatchObject({ partner: "3", give: ["m1"], get: ["p1", "p2"], drops: expect.any(Array) });
    expect(apiMock.sendSimTrade.mock.calls[0][1].drops).toHaveLength(1);
  });

  it("offers no AI team to trade with when AI trades are off", async () => {
    show(ctxOf({ caps: { ...LEAGUE_CAPS, ai_trades: false } }));
    fireEvent.click(await screen.findByRole("tab", { name: /Make an offer/ }));
    expect(await screen.findByText("Pine Ridge")).toBeInTheDocument();
    expect(screen.queryByText("Wolves")).toBeNull();
  });

  it("opens with the partner preselected from a link, and names the partner as such", async () => {
    apiMock.previewSimTrade.mockResolvedValue({ ok: true, reason: "", executed: false, verdict: null, fair: { read: "even", favors_team_id: null, text: "Even." }, needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] } });
    show(ctxOf(), { partner: "3", get: "p1" });
    expect(await screen.findByRole("button", { name: "Change partner" })).toBeInTheDocument();
    expect(screen.getAllByText("Pine Ridge").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pia Person").length).toBeGreaterThan(0);
  });
});

describe("a league on the solo trades screen: the inbox", () => {
  const item = { id: "i1", type: "trade_offer", kind: "offer", from: { team_id: "2", name: "Wolves", persona_id: "p", is_ai: true }, you_give: [mine[0]], you_get: [aiRoster[0]], message: "We like your receiver.", expires_week: 3, needs: { team_id: "1", drops_needed: 0, over_by: 0, must_drop_positions: [] } };
  const out = { id: "o9", type: "trade_offer_out", to: { team_id: "2", name: "Wolves", persona_id: "p", is_ai: true }, you_give: [mine[1]], you_get: [aiRoster[1]], expires_week: 3, to_ai: true, answer_by: "2027-01-05T15:10:00Z", paused: false };

  it("lists an AI offer with its AI label and answers it through the league's inbox", async () => {
    apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [item], outgoing: [] });
    apiMock.respondSimInbox.mockResolvedValue({ ok: true, reason: "", executed: true, status: "accepted", items: [], outgoing: [] });
    show(ctxOf());
    const card = await screen.findByTestId("sim-offer-card");
    expect(within(card).getByText("AI")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apiMock.respondSimInbox).toHaveBeenCalledWith("league:L1", "i1", "accept", undefined));
  });

  it("labels a counter offer from an AI team", async () => {
    apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [{ ...item, kind: "counter" }], outgoing: [] });
    show(ctxOf());
    expect(await screen.findByText("Counter offer")).toBeInTheDocument();
  });

  it("says an accepted trade waits for the commissioner", async () => {
    apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [item], outgoing: [] });
    apiMock.respondSimInbox.mockResolvedValue({ ok: true, reason: "", executed: false, status: "review", items: [], outgoing: [] });
    const ctx = ctxOf();
    show(ctx);
    fireEvent.click(within(await screen.findByTestId("sim-offer-card")).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(ctx.notify).toHaveBeenCalledWith(expect.stringContaining("waits for the commissioner"), "success"));
  });

  it("lists offers waiting for an answer with the time, and withdraws one", async () => {
    apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [], outgoing: [out] });
    apiMock.tradeAction.mockResolvedValue({ ok: true, reason: "" });
    show(ctxOf());
    const card = await screen.findByTestId("sim-outgoing-card");
    expect(within(card).getByTestId("sim-outgoing-line")).toHaveTextContent("Wolves answers by");
    expect(within(card).getByText("AI")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(apiMock.tradeAction).toHaveBeenCalledWith("L1", "o9/cancel", expect.objectContaining({ command_id: expect.any(String) })));
  });

  it("says the answer comes after the league starts again when it is paused", async () => {
    apiMock.getSimInbox.mockResolvedValue({ ok: true, reason: "", items: [], outgoing: [{ ...out, answer_by: null, paused: true }] });
    apiMock.getLeagueTrades.mockResolvedValue(centre({ paused: true }));
    show(ctxOf());
    expect(await screen.findByTestId("sim-outgoing-line")).toHaveTextContent("Wolves answers after the league starts again.");
    expect(await screen.findByTestId("trades-paused")).toBeInTheDocument();
  });

  it("shows an answered offer: declined with the AI's reason, and the league's trades", async () => {
    apiMock.getLeagueTrades.mockResolvedValue(centre({ recent: [centreOffer({ ai: { side: "to", team_id: "2", waiting: false, answer_by: null, paused: false, answer: { decision: "decline", reason: "They are set at wide receiver." } } })] }));
    show(ctxOf());
    fireEvent.click(await screen.findByText("Your past offers"));
    const row = await screen.findByTestId("trade-offer-o1");
    expect(row).toHaveTextContent("AI");
    expect(row).toHaveTextContent("Declined");
    fireEvent.click(row);
    expect(await screen.findByText("They are set at wide receiver.")).toBeInTheDocument();
  });

  it("gives the commissioner the review of a trade between two people, with approve and veto", async () => {
    const waiting = centreOffer({
      id: "w1",
      status: "review",
      direction: "league",
      from_team: { team_id: "3", name: "Pine Ridge", is_ai: false },
      to_team: { team_id: "4", name: "Lakeside", is_ai: false },
      closed_reason: null,
      closed_text: "",
      review: { waiting: true, auto_at: "2027-01-06T10:00:00Z", paused: false, text: "" },
      can: { accept: false, decline: false, counter: false, cancel: false, approve: true, veto: true },
    });
    apiMock.getLeagueTrades.mockResolvedValue(centre({ is_commissioner: true, waiting: [waiting] }));
    show(ctxOf());
    expect(await screen.findByText("Waiting for you to review")).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("trade-offer-w1"));
    expect(await screen.findByRole("button", { name: "Approve trade" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Veto trade" })).toBeInTheDocument();
  });
});

describe("a league on the solo trades screen: the trade block", () => {
  it("shows My block when the league has a block, with managers' blocks and AI labels", async () => {
    apiMock.getSimBlock.mockResolvedValue({
      ok: true,
      reason: "",
      enabled: true,
      mine: [],
      max_items: 8,
      offers_from_block: 0,
      league: [
        { team_id: "2", name: "Wolves", is_ai: true, stance: "rebuilding", looking_for: "QB", needs: ["QB"], items: [{ asset: aiRoster[0], why: "Selling a veteran." }] },
        { team_id: "3", name: "Pine Ridge", is_ai: false, stance: null, looking_for: null, needs: ["TE"], items: [{ asset: personRoster[0], why: "On the block" }] },
      ],
    });
    show(ctxOf());
    fireEvent.click(await screen.findByRole("tab", { name: /My block/ }));
    const block = await screen.findByTestId("sim-block");
    expect(await within(block).findByText("Pine Ridge")).toBeInTheDocument();
    expect(within(block).getAllByText("AI")).toHaveLength(1);
    expect(within(block).getByText("rebuilding")).toBeInTheDocument();
  });

  it("hides My block when the league has none", async () => {
    show(ctxOf({ caps: { ...LEAGUE_CAPS, block: false } }));
    await screen.findByRole("tab", { name: /Make an offer/ });
    expect(screen.queryByRole("tab", { name: /My block/ })).toBeNull();
  });

  it("puts a player on the block through the league", async () => {
    show(ctxOf());
    apiMock.putSimBlock.mockResolvedValue({ ok: true, reason: "", enabled: true, mine: [{ asset: mine[0], looking_for: null, since_week: 3 }], league: [], max_items: 8, offers_from_block: 0 });
    fireEvent.click(await screen.findByRole("tab", { name: /My block/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Put Mina Mine on the block" }));
    await waitFor(() => expect(apiMock.putSimBlock).toHaveBeenCalledWith("league:L1", { asset_id: "m1", on: true, looking_for: null }));
  });
});

describe("a league on the solo trades screen: the rules of the league", () => {
  it("says what the league's rules are and that it is paused", async () => {
    apiMock.getLeagueTrades.mockResolvedValue(centre({ paused: true }));
    show(ctxOf());
    expect(await screen.findByTestId("trades-rules")).toHaveTextContent("The trade deadline is after week 10.");
    expect(await screen.findByTestId("trades-paused")).toHaveTextContent("The league is paused.");
  });

  it("has nothing to open in a league with no trades at all", async () => {
    show(ctxOf({ caps: { ...LEAGUE_CAPS, ai_trades: false, people_trades: false } }));
    expect(await screen.findByText("Trades are not open yet")).toBeInTheDocument();
  });

  it("a solo game reads no trade centre and shows no AI label", async () => {
    show(ctxOf({ gameId: "g1", caps: SOLO_CAPS }));
    await screen.findByRole("tab", { name: /Make an offer/ });
    expect(apiMock.getLeagueTrades).not.toHaveBeenCalled();
    expect(screen.queryByTestId("trades-league-notes")).toBeNull();
  });
});
