import { describe, expect, it } from "vitest";

import {
  simStartNotice,
  simBlockTag,
  simStatusOptions,
  simFilterGroups,
  simFilterSummary,
  simFilterValues,
  SIM_SORT_OPTIONS,
  simApplyTradeSeed,
  simTradeSeedFor,
  simChecklistProgress,
  simChecklistTone,
  simLevelLabel,
  simLevelTone,
  simMarginLine,
  simRowEdge,
  simRowGap,
  simShortName,
  simStandingsWindow,
  simStrengthNeedLine,
  simTrendText,
  simWinChanceLabel,
  simWinChanceTone,
  SIM_QUEUE_MAX,
  normalizeSimResult,
  simGradeSummaryText,
  simPlayoffResultLabel,
  SIM_TRADE_EMPTY,
  simAdvanceBlockers,
  simAdvanceLabel,
  simAdvanceWarnings,
  simAssignSlot,
  simClaimPayload,
  simDefaultFilter,
  simDraftClockLine,
  simFilterQuery,
  simFilterReducer,
  simGameErrorGate,
  simGameGate,
  simGameLiteLine,
  simGamePaywalled,
  simGatePreview,
  simGamePreviewLine,
  simPreviewBannerVisible,
  simHeadshotId,
  simPlayerInitials,
  simPlayerSubline,
  simCounterDeltaLine,
  simFilterPositionsFor,
  simPosMatches,
  simSlotRepeatsPosition,
  simGameReasonMessage,
  simGameStage,
  simLineupPayload,
  simNeedsDrop,
  simNewGameBlock,
  simGameDeleteConfirm,
  simGameDeletePrompt,
  simCanManageGames,
  simGameDeleteFailure,
  simPickLabel,
  simPlayoffRoundLabel,
  simQueueReducer,
  simRosterNeeds,
  simSlotAccepts,
  simTradableIn,
  simBenchSwapTargets,
  simBenchOffersReserveMove,
  simSlotCandidates,
  simSlotLabels,
  simDeriveLayout,
  simImportableLeagues,
  simPositionsFor,
  simSettingsSummary,
  simSetupAdvancedChanged,
  simSetupBlock,
  simLeagueTeamLabel,
  simPreselectedRosterId,
  simTeamNameChoices,
  SIM_NAME_CUSTOM,
  SIM_NAME_RANDOM,
  simSetupBody,
  simSetupDefaults,
  simSetupSummary,
  simTradable,
  simTradeClosedReason,
  simTradeKey,
  simTradePayload,
  simTradeReady,
  simTradeReducer,
  simAutoPickConfirmText,
  simValueOverAdpLabel,
  simWeekHeading,
  type SimGame,
  type SimGamePlayer,
  type SimLineupSlot,
  simApplyDelta,
  simOptimisticClaim,
  simKeepResolved,
  simWithout,
} from "./simGame";

function player(id: string, pos: SimGamePlayer["pos"], projection = 10): SimGamePlayer {
  return { id, name: `P${id}`, pos, team: "KC", age: 25, adp: 10, projection, floor: 5, ceiling: 20, status: "healthy", out_weeks: 0, bye_week: 9 };
}

function game(overrides: Partial<SimGame> = {}): SimGame {
  return {
    id: "g1",
    status: "in_season",
    week: 4,
    phase: "regular_season",
    round: null,
    seed: 1,
    engine_version: "game-1.0.0",
    settings: { teams: 12, scoring: "ppr", difficulty: "normal", regular_weeks: 14, playoff_teams: 6, playoff_weeks: 3, trade_deadline_week: 10, roster_limit: 16, rounds: 14, slots: ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K"], user_slot: 3, auto_lineup: false },
    you: null,
    this_week: null,
    pending: { claims: 0, inbox: 0, lineup_warnings: 0, roster_size: 16, roster_limit: 16, cuts_needed: 0 },
    can_trade: true,
    trade_deadline_week: 10,
    grade_letter: null,
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

describe("gating", () => {
  it("treats premium_required as a paywall, not an error", () => {
    const gate = simGameGate({ ok: true, reason: "premium_required", is_premium: false, upsell: { title: "t", body: "b" }, preview: { weeks_left: 0, paywall_week: 4, paywalled: true } });
    expect(gate).toEqual({ kind: "premium", upsell: { title: "t", body: "b" }, preview: { weeks_left: 0, paywall_week: 4, paywalled: true } });
  });

  it("a Pro caller at the game limit is blocked, a Free one gets the upsell", () => {
    expect(simGameGate({ reason: "game_limit_reached", is_premium: true, max_games: 3 }).kind).toBe("blocked");
    expect(simGameGate({ reason: "game_limit_reached", is_premium: false, upsell: null }).kind).toBe("premium");
  });

  it("maps storage, busy, conflict and rule reasons", () => {
    expect(simGameGate({ reason: "sim_storage_unavailable" })).toEqual({ kind: "unavailable", cause: "storage" });
    expect(simGameGate({ reason: "conflict" })).toEqual({ kind: "conflict" });
    expect(simGameGate({ reason: "player_taken" })).toMatchObject({ kind: "blocked", reason: "player_taken" });
    expect(simGameGate({ ok: true, reason: "" })).toEqual({ kind: "ready" });
    expect(simGameGate(null)).toEqual({ kind: "unavailable", cause: "off" });
  });

  it("prefers the engine's own message for a rule reason", () => {
    const gate = simGameGate({ reason: "wrong_phase", message: "The draft is over." });
    expect(gate).toMatchObject({ kind: "blocked", message: "The draft is over." });
  });

  it("classifies thrown errors by status", () => {
    expect(simGameErrorGate({ status: 404 })).toEqual({ kind: "unavailable", cause: "off" });
    expect(simGameErrorGate({ status: 409 })).toEqual({ kind: "conflict" });
    expect(simGameErrorGate({ status: 503, code: "server_busy" })).toEqual({ kind: "unavailable", cause: "busy" });
    expect(simGameErrorGate({ status: 500 })).toBeNull();
    expect(simGameErrorGate("boom")).toBeNull();
  });

  it("explains cuts needed with the count", () => {
    expect(simGameReasonMessage("roster_over_limit", { cuts_needed: 2 })).toContain("Cut 2 players");
    expect(simGameReasonMessage("roster_over_limit", { cuts_needed: 1 })).toContain("Cut 1 player ");
    expect(simGameReasonMessage("")).toBe("");
  });

  it("free season copy says 1 free season, then flips once it is complete", () => {
    expect(simGamePreviewLine(null)).toBeNull();
    const playing = { free_season: true, weeks_left: 12, paywall_week: 18, paywalled: false };
    expect(simGamePreviewLine(playing)).toContain("1 free season");
    expect(simGamePreviewLine(playing)).not.toMatch(/week \d/i);
    const over = { free_season: true, weeks_left: 0, paywall_week: 18, paywalled: true };
    expect(simGamePreviewLine(over)).toContain("free season is complete");
    expect(simGamePaywalled(over)).toBe(true);
    expect(simGamePaywalled(playing)).toBe(false);
    expect(simGamePaywalled(null)).toBe(false);
  });

  it("a premium gate with no preview holds the paywalled one, never null (null means Pro)", () => {
    expect(simGamePaywalled(simGatePreview({ preview: null }))).toBe(true);
    expect(simGamePaywalled(simGatePreview({}))).toBe(true);
    const own = { free_season: true, weeks_left: 3, paywall_week: 18, paywalled: false };
    expect(simGatePreview({ preview: own })).toBe(own);
  });
});

describe("advance", () => {
  it("blocks on cuts and paywall, warns on lineup and inbox", () => {
    const g = game({ pending: { claims: 0, inbox: 2, lineup_warnings: 1, roster_size: 18, roster_limit: 16, cuts_needed: 2 } });
    expect(simAdvanceBlockers(g).map((b) => b.code)).toEqual(["cuts"]);
    expect(simAdvanceBlockers(g, { weeks_left: 0, paywall_week: 4, paywalled: true }).map((b) => b.code)).toEqual(["paywalled", "cuts"]);
    expect(simAdvanceBlockers(game()).length).toBe(0);
    expect(simAdvanceBlockers(null)[0].code).toBe("no_game");
    expect(simAdvanceWarnings(g)).toHaveLength(2);
    expect(simAdvanceWarnings(game())).toEqual([]);
  });

  it("labels the button for the phase", () => {
    expect(simAdvanceLabel(game())).toBe("Advance to week 5");
    expect(simAdvanceLabel(game({ phase: "playoffs", week: 16 }))).toBe("Play playoff week 16");
  });
});

describe("stage, headings and rounds", () => {
  it("maps status to stage", () => {
    expect(simGameStage({ status: "drafting" })).toBe("draft");
    expect(simGameStage({ status: "in_season" })).toBe("week");
    expect(simGameStage({ status: "playoffs" })).toBe("playoffs");
    expect(simGameStage({ status: "complete" })).toBe("final");
  });

  it("names playoff rounds from the week", () => {
    const s = { regular_weeks: 14, playoff_weeks: 3 };
    expect(simPlayoffRoundLabel(15, s)).toBe("Quarterfinals");
    expect(simPlayoffRoundLabel(16, s)).toBe("Semifinals");
    expect(simPlayoffRoundLabel(17, s)).toBe("Championship");
    expect(simWeekHeading(game())).toBe("Week 4 of 14");
    expect(simWeekHeading(game({ phase: "playoffs", week: 17 }))).toBe("Championship · Week 17");
  });

  it("describes saved games", () => {
    const base = { settings: { regular_weeks: 14 } };
    expect(simGameLiteLine({ ...base, status: "drafting", current_week: 0, grade_letter: null })).toBe("Draft in progress");
    expect(simGameLiteLine({ ...base, status: "in_season", current_week: 5, grade_letter: null })).toBe("Week 5 of 14");
    expect(simGameLiteLine({ ...base, status: "offseason", current_week: 18, grade_letter: null })).toBe("Offseason · next: Rookie draft");
    expect(simGameLiteLine({ ...base, status: "complete", current_week: 17, grade_letter: "B+" })).toBe("Finished · Grade B+");
  });

  it("explains why a new game is blocked", () => {
    expect(simNewGameBlock(0, 1, false)).toBeNull();
    expect(simNewGameBlock(1, 1, false)).toContain("Free includes 1 season in 1 saved game");
    expect(simNewGameBlock(0, 1, false, true)).toContain("used your 1 free season");
    expect(simNewGameBlock(0, 3, true, true)).toBeNull();
    expect(simNewGameBlock(1, 1, false)).toContain("You have 1 of 1 saved game.");
    expect(simNewGameBlock(3, 3, true)).toContain("You have 3 of 3 saved games");
    expect(simNewGameBlock(3, 3, true)).toContain("delete one");
  });

  it("names a game in the delete confirm and classifies delete failures", () => {
    const g = { settings: { regular_weeks: 14, teams: 12, scoring: "ppr" as const }, status: "complete" as const, current_week: 17, grade_letter: "B+" };
    expect(simGameDeleteConfirm(g)).toContain("Finished · Grade B+");
    expect(simGameDeleteConfirm(g)).toContain("cannot be undone");
    expect(simGameDeleteFailure({ status: 404 })).toMatchObject({ remove: true });
    expect(simGameDeleteFailure({ status: 409 })).toMatchObject({ remove: false, refresh: true });
    expect(simGameDeleteFailure({ status: 503 }).message).toContain("busy");
    // A raw exception string is never shown (item: plain words); an API error written for people still is.
    expect(simGameDeleteFailure(new Error("boom"))).toMatchObject({ message: "Could not delete the game. Try again.", tone: "danger" });
    expect(simGameDeleteFailure(Object.assign(new Error("Not your game."), { status: 403 }))).toMatchObject({ message: "Not your game.", tone: "danger" });
  });
});

describe("draft queue reducer", () => {
  it("adds uniquely, caps, removes and reorders", () => {
    let s = simQueueReducer({ ids: [] }, { type: "add", id: "a" });
    s = simQueueReducer(s, { type: "add", id: "b" });
    s = simQueueReducer(s, { type: "add", id: "a" });
    expect(s.ids).toEqual(["a", "b"]);
    s = simQueueReducer(s, { type: "move", id: "b", delta: -1 });
    expect(s.ids).toEqual(["b", "a"]);
    expect(simQueueReducer(s, { type: "move", id: "b", delta: -1 })).toBe(s);
    s = simQueueReducer(s, { type: "remove", id: "b" });
    expect(s.ids).toEqual(["a"]);
    const full = { ids: Array.from({ length: SIM_QUEUE_MAX }, (_, i) => `p${i}`) };
    expect(simQueueReducer(full, { type: "add", id: "x" })).toBe(full);
    expect(simQueueReducer({ ids: ["a", "a", "b"] }, { type: "set", ids: ["a", "a", "b"] }).ids).toEqual(["a", "b"]);
  });

  it("prunes drafted players", () => {
    const s = { ids: ["a", "b", "c"] };
    expect(simQueueReducer(s, { type: "prune", taken: ["b"] }).ids).toEqual(["a", "c"]);
    expect(simQueueReducer(s, { type: "prune", taken: ["z"] })).toBe(s);
  });
});

describe("player filter reducer", () => {
  it("resets to page 1 on any filter change but not on paging", () => {
    let f = simDefaultFilter();
    f = simFilterReducer(f, { type: "page", value: 3 });
    expect(f.page).toBe(3);
    f = simFilterReducer(f, { type: "pos", value: "RB" });
    expect(f).toMatchObject({ pos: "RB", page: 1 });
    f = simFilterReducer(f, { type: "page", value: 2 });
    f = simFilterReducer(f, { type: "sort", value: "overall" });
    expect(f.page).toBe(1);
    expect(simFilterReducer(f, { type: "sort", value: "overall" })).toBe(f);
    expect(simFilterReducer(f, { type: "page", value: -4 }).page).toBe(1);
  });

  it("builds a compact query string", () => {
    expect(simFilterQuery(simDefaultFilter())).toBe("page=1&page_size=40");
    const q = simFilterQuery(simDefaultFilter({ q: " Kelce ", pos: "TE", status: "available", sort: "adp", page: 2 }), 25);
    expect(q).toBe("q=Kelce&pos=TE&status=available&sort=adp&page=2&page_size=25");
  });
});

describe("draft helpers", () => {
  it("labels picks and the clock", () => {
    expect(simPickLabel(1, 12)).toBe("Round 1, pick 1");
    expect(simPickLabel(14, 12)).toBe("Round 2, pick 2");
    const base = { status: "in_progress" as const, pick_no: 5, total_picks: 168, picks_until_you: 3, on_the_clock: { team_id: "2", name: "Rivals", is_you: false } };
    expect(simDraftClockLine(base)).toBe("Rivals is picking. Your pick is 3 picks away.");
    expect(simDraftClockLine({ ...base, on_the_clock: { team_id: "3", name: "Me", is_you: true } })).toBe("You are on the clock.");
    expect(simDraftClockLine({ ...base, status: "complete" })).toBe("Draft complete.");
  });

  it("counts roster needs against starter slots", () => {
    const needs = simRosterNeeds([player("1", "RB"), player("2", "RB"), player("3", "RB"), player("4", "QB")], ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K"]);
    expect(needs.find((n) => n.pos === "RB")).toEqual({ pos: "RB", have: 3, starters: 2 });
    expect(needs.find((n) => n.pos === "QB")).toEqual({ pos: "QB", have: 1, starters: 1 });
    expect(needs.find((n) => n.pos === "K")).toEqual({ pos: "K", have: 0, starters: 1 });
  });

  it("labels picks against ADP", () => {
    expect(simValueOverAdpLabel(4.2)).toBe("Steal +4");
    expect(simValueOverAdpLabel(-6)).toBe("Reach -6");
    expect(simValueOverAdpLabel(0.2)).toBe("On ADP");
    expect(simValueOverAdpLabel(null)).toBe("");
  });
});

describe("lineup", () => {
  const slots = (...entries: [SimLineupSlot["slot"], SimGamePlayer | null][]): SimLineupSlot[] => entries.map(([slot, p]) => ({ slot, player: p }));

  it("knows slot eligibility", () => {
    expect(simSlotAccepts("FLEX", "RB")).toBe(true);
    expect(simSlotAccepts("FLEX", "QB")).toBe(false);
    expect(simSlotAccepts("FLEX", "K")).toBe(false);
    expect(simSlotAccepts("RB", "WR")).toBe(false);
    expect(simSlotAccepts("K", "K")).toBe(true);
  });

  it("numbers duplicate slots only", () => {
    expect(simSlotLabels(slots(["QB", null], ["RB", null], ["RB", null], ["FLEX", null]))).toEqual(["QB", "RB1", "RB2", "FLEX"]);
  });

  it("lists eligible candidates best projection first", () => {
    const a = player("a", "RB", 8);
    const b = player("b", "WR", 20);
    const c = player("c", "RB", 15);
    const cands = simSlotCandidates("FLEX", slots(["RB", c]), [a, b]);
    expect(cands.map((x) => x.player.id)).toEqual(["b", "c", "a"]);
    expect(cands.find((x) => x.player.id === "c")?.from).toBe("slot");
  });

  it("swaps a bench player in and benches the displaced starter", () => {
    const starter = player("s", "RB");
    const bench = player("b", "RB");
    const out = simAssignSlot({ slots: slots(["RB", starter]), bench: [bench] }, 0, bench);
    expect(out.slots[0].player?.id).toBe("b");
    expect(out.bench.map((p) => p.id)).toEqual(["s"]);
  });

  it("swaps two starters when both fit, else empties the vacated slot", () => {
    const rb = player("rb", "RB");
    const rb3 = player("rb3", "RB");
    const swapped = simAssignSlot({ slots: slots(["FLEX", rb], ["RB", rb3]), bench: [] }, 0, rb3);
    expect(swapped.slots.map((s) => s.player?.id)).toEqual(["rb3", "rb"]);
    expect(swapped.bench).toEqual([]);
    // The displaced RB cannot play WR: the WR slot empties and he goes to the bench.
    const wr = player("wr", "WR");
    const emptied = simAssignSlot({ slots: slots(["FLEX", rb], ["WR", wr]), bench: [] }, 0, wr);
    expect(emptied.slots.map((s) => s.player?.id ?? null)).toEqual(["wr", null]);
    expect(emptied.bench.map((p) => p.id)).toEqual(["rb"]);
  });

  it("refuses an ineligible assignment and can empty a slot", () => {
    const edit = { slots: slots(["QB", player("q", "QB")]), bench: [player("r", "RB")] };
    expect(simAssignSlot(edit, 0, player("r", "RB"))).toBe(edit);
    const emptied = simAssignSlot(edit, 0, null);
    expect(emptied.slots[0].player).toBeNull();
    expect(emptied.bench.map((p) => p.id).sort()).toEqual(["q", "r"]);
  });

  it("builds the exact PUT payload in slot order", () => {
    expect(simLineupPayload(slots(["QB", player("q", "QB")], ["K", null]))).toEqual({ slots: [{ slot: "QB", player_id: "q" }, { slot: "K", player_id: null }] });
  });
});

describe("waivers", () => {
  it("needs a drop only when the roster is full", () => {
    expect(simNeedsDrop(16, 16)).toBe(true);
    expect(simNeedsDrop(15, 16)).toBe(false);
    expect(simNeedsDrop(15, 16, 1)).toBe(true);
  });
  it("builds the claim payload", () => {
    expect(simClaimPayload({ add: null, drop: null, startSlot: null })).toBeNull();
    expect(simClaimPayload({ add: player("a", "WR"), drop: player("d", "WR"), startSlot: "WR" })).toEqual({ add: "a", drop: "d", start_slot: "WR" });
    expect(simClaimPayload({ add: player("a", "WR"), drop: null, startSlot: null })).toEqual({ add: "a", drop: null, start_slot: null });
  });
});

describe("trade builder", () => {
  it("caps each side at three and toggles off", () => {
    let s = SIM_TRADE_EMPTY;
    s = simTradeReducer(s, { type: "partner", teamId: "7" });
    for (const id of ["a", "b", "c", "d"]) s = simTradeReducer(s, { type: "toggle", side: "give", id });
    expect(s.give).toEqual(["a", "b", "c"]);
    s = simTradeReducer(s, { type: "toggle", side: "give", id: "b" });
    expect(s.give).toEqual(["a", "c"]);
  });

  it("changing partner clears what you asked for but keeps what you give", () => {
    let s = simTradeReducer(SIM_TRADE_EMPTY, { type: "partner", teamId: "7" });
    s = simTradeReducer(s, { type: "toggle", side: "give", id: "a" });
    s = simTradeReducer(s, { type: "toggle", side: "get", id: "x" });
    const next = simTradeReducer(s, { type: "partner", teamId: "8" });
    expect(next).toEqual({ partner: "8", give: ["a"], get: [] });
    expect(simTradeReducer(s, { type: "partner", teamId: "7" })).toBe(s);
  });

  it("is ready only with a partner and both sides, and keys order-independently", () => {
    expect(simTradeReady({ partner: "7", give: ["a"], get: [] })).toBe(false);
    expect(simTradeReady({ partner: null, give: ["a"], get: ["b"] })).toBe(false);
    expect(simTradeReady({ partner: "7", give: ["a"], get: ["b"] })).toBe(true);
    expect(simTradeKey({ partner: "7", give: ["b", "a"], get: ["c"] })).toBe(simTradeKey({ partner: "7", give: ["a", "b"], get: ["c"] }));
    expect(simTradePayload({ partner: "7", give: ["a"], get: [] })).toBeNull();
    expect(simTradePayload({ partner: "7", give: ["a"], get: ["b"] })).toEqual({ partner: "7", give: ["a"], get: ["b"] });
  });

  it("explains why trading is closed", () => {
    expect(simTradeClosedReason({ can_trade: true, phase: "regular_season", trade_deadline_week: 10 })).toBeNull();
    expect(simTradeClosedReason({ can_trade: false, phase: "playoffs", trade_deadline_week: 10 })).toMatch(/playoffs/);
    expect(simTradeClosedReason({ can_trade: false, phase: "regular_season", trade_deadline_week: 10 })).toMatch(/deadline/);
  });
});


describe("league settings and start modes (setup)", () => {
  const options = {
    options: {
      teams: { values: [8, 10, 12, 14], default: 12 },
      scoring: { values: ["ppr", "half", "std"], default: "half" },
      te_premium: { values: [0, 0.5, 1], default: 0 },
      superflex: { default: false },
      include_k: { default: true },
      include_def: { default: false },
      bench: { min: 4, max: 10, default: 8 },
      difficulty: { values: ["easy", "normal", "hard"], default: "normal" },
      user_slot: { min: 1, max: 14, default: null },
      auto_lineup: { default: false },
    },
    layout: { base_slots: ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"], draft_spare_spots: 2 },
  } as unknown as Parameters<typeof simSetupDefaults>[0];

  it("quick start is 12 teams, half PPR and the standard lineup", () => {
    const d = simSetupDefaults(options);
    expect(d).toMatchObject({ start: "fresh", teams: 12, scoring: "half", tePremium: 0, superflex: false, includeK: true, includeDef: false, bench: 8 });
    expect(simSetupDefaults(null)).toMatchObject({ teams: 12, scoring: "half", bench: 8, includeK: true });
    expect(simSetupBody(d)).toEqual({ difficulty: "normal", auto_lineup: false, tiebreaker: "points_for", random_team_name: true, teams: 12, scoring: "half", te_premium: 0, superflex: false, include_k: true, include_def: false, bench: 8, mode: "redraft", user_slot: null });
  });

  it("derives lineup, roster size and draft rounds exactly like the engine (same table as the backend test)", () => {
    const table: [boolean, boolean, boolean, number, number, number, number][] = [
      [false, true, false, 8, 8, 16, 14],
      [true, true, false, 8, 9, 17, 15],
      [true, false, true, 6, 9, 15, 13],
      [false, false, false, 4, 7, 11, 9],
      [true, true, true, 10, 10, 20, 18],
    ];
    for (const [superflex, includeK, includeDef, bench, slots, limit, rounds] of table) {
      const got = simDeriveLayout({ superflex, includeK, includeDef, bench });
      expect([got.slots.length, got.rosterLimit, got.rounds]).toEqual([slots, limit, rounds]);
      expect([got.slots.includes("SUPER_FLEX"), got.slots.includes("K"), got.slots.includes("DEF")]).toEqual([superflex, includeK, includeDef]);
    }
    expect(simDeriveLayout(simSetupDefaults(null)).slots).toEqual(["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K"]);
  });

  it("flex spot: RB/WR/TE is the default and is never sent; RB/WR swaps the slot and is sent", () => {
    const d = simSetupDefaults(options);
    expect(d.flexType).toBe("flex");
    expect(simSetupBody(d)).not.toHaveProperty("flex_type");
    const s = { ...d, flexType: "rb_wr" as const };
    expect(simSetupBody(s)).toMatchObject({ flex_type: "rb_wr" });
    expect(d.wrSlots).toBe(2);
    expect(simSetupBody(d)).not.toHaveProperty("wr_slots");
    expect(simSetupBody({ ...d, wrSlots: 3 })).toMatchObject({ wr_slots: 3 });
    expect(simDeriveLayout({ ...d, wrSlots: 3 }).slots).toEqual(["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "K"]);
    expect(simSetupAdvancedChanged(s, d)).toBe(1);
    expect(simDeriveLayout(s).slots).toEqual(["QB", "RB", "RB", "WR", "WR", "TE", "WRRB_FLEX", "K"]);
    expect(simSlotAccepts("WRRB_FLEX", "TE")).toBe(false);
    expect(simSlotAccepts("WRRB_FLEX", "RB") && simSlotAccepts("WRRB_FLEX", "WR")).toBe(true);
    expect(simSlotAccepts("FLEX", "TE")).toBe(true);
    expect(simFilterPositionsFor(["QB", "WRRB_FLEX"]).find((p) => p.label === "FLEX")?.value).toBe("WRRB_FLEX");
    expect(simPosMatches("TE", "WRRB_FLEX")).toBe(false);
    expect(simSettingsSummary({ flex_type: "rb_wr" })).toBe("RB/WR flex");
    expect(simSettingsSummary({ wr_slots: 3 })).toBe("3 WR");
  });

  it("bench swap lists only the lineup slots his position fits; the IR/taxi move shows only when it could happen", () => {
    const wr = { id: "w1", pos: "WR" as const };
    const slots = [
      { slot: "QB", player: null },
      { slot: "WR", player: { id: "w2", pos: "WR" } },
      { slot: "WRRB_FLEX", player: null },
      { slot: "FLEX", player: { id: "w1", pos: "WR" } },
      { slot: "TE", player: { id: "t1", pos: "TE" } },
    ] as never;
    expect(simBenchSwapTargets(wr, slots, ["QB", "WR", "W/R", "FLEX", "TE"]).map((t) => [t.index, t.label, t.current?.id ?? null])).toEqual([[1, "WR", "w2"], [2, "W/R", null]]);
    expect(simBenchSwapTargets({ id: "t9", pos: "TE" }, slots, ["QB", "WR", "W/R", "FLEX", "TE"]).map((t) => t.label)).toEqual(["FLEX", "TE"]);
    const ctx = { reserves: { enabled: true, ir_slots: 2, ir_used: 0, taxi_slots: 0, taxi_used: 0 } as never, rosterSize: 10, rosterLimit: 16 };
    const healthy = { squad: "roster" as const, status: "healthy" as const, out_weeks: 0, pos: "WR" as const, taxi_eligible: false };
    expect(simBenchOffersReserveMove(healthy, ctx)).toBe(false);
    expect(simBenchOffersReserveMove({ ...healthy, status: "out", out_weeks: 3 }, ctx)).toBe(true);
  });

  it("sends advanced options and counts what changed", () => {
    const d = simSetupDefaults(options);
    const s = { ...d, teams: 14, scoring: "std" as const, tePremium: 0.5, superflex: true, includeDef: true, bench: 6, slot: "3", nameChoice: SIM_NAME_CUSTOM, name: " Mine " };
    expect(simSetupBody(s)).toMatchObject({ teams: 14, scoring: "std", te_premium: 0.5, superflex: true, include_def: true, bench: 6, user_slot: 3, team_name: "Mine" });
    expect(simSetupAdvancedChanged(s, d)).toBe(6);
    expect(simSetupAdvancedChanged(d, d)).toBe(0);
    expect(simSetupSummary(s, options?.layout)).toBe("14 teams, 14-round snake draft. Starters: QB, RB, RB, WR, WR, TE, FLEX, SUPER_FLEX, K, DEF. Roster 16.");
  });

  it("starting from a league sends only what the league does not decide, and needs a league", () => {
    const d = { ...simSetupDefaults(options), start: "league" as const, teams: 8, name: "", leagueId: "" };
    expect(simSetupBlock(d)).toMatch(/Pick one of your leagues/);
    const noTeam = { ...d, leagueId: "123", difficulty: "hard" as const, auto: true };
    expect(simSetupBlock(noTeam)).toMatch(/Pick which team is yours/);
    const ready = { ...noTeam, rosterId: "7", name: "typed name is ignored" };
    expect(simSetupBlock(ready)).toBeNull();
    expect(simSetupBody(ready)).toEqual({ difficulty: "hard", auto_lineup: true, tiebreaker: "points_for", start: "league", league_id: "123", roster_id: "7" });
    expect(simSetupSummary(ready)).toMatch(/nothing changes in your real league/);
    expect(simSetupBlock(simSetupDefaults(options))).toBeNull();
  });

  it("Start from: the preseason is the default and never sent; the current point is sent only with a league start", () => {
    const ready = { ...simSetupDefaults(options), start: "league" as const, leagueId: "123", rosterId: "7" };
    expect(ready.startPoint).toBe("preseason");
    expect(simSetupBody(ready)).not.toHaveProperty("start_point");
    expect(simSetupBody({ ...ready, startPoint: "current" })).toMatchObject({ start: "league", start_point: "current" });
    expect(simSetupBody({ ...simSetupDefaults(options), startPoint: "current" })).not.toHaveProperty("start_point"); // a new league ignores it
    expect(simSetupSummary({ ...ready, startPoint: "current" })).toMatch(/as of its current week/);
    expect(simSettingsSummary({ teams: 12, start: "league", start_week: 6 })).toMatch(/From your league, Week 6$/);
    expect(simSettingsSummary({ teams: 12, start: "league" })).toMatch(/From your league$/);
  });

  it("the start notice says what happened to a current-point request, and nothing for any other start", () => {
    const ask = { start: "league" as const, start_point: "current" as const };
    expect(simStartNotice({ settings: { start_week: 6 }, notes: [] }, ask)).toBe("Started at Week 6 with your league's real record and lineups.");
    expect(simStartNotice({ settings: { start_week: 6 }, notes: ["trade_deadline_passed"] }, ask)).toMatch(/trade deadline has already passed/);
    expect(simStartNotice({ settings: {}, notes: ["start_fell_back_to_preseason:offseason"] }, ask)).toMatch(/started at Week 1 of the preseason/);
    expect(simStartNotice({ settings: {} }, { start: "league" })).toBeNull();
    expect(simStartNotice({ settings: {} }, { start: "fresh" })).toBeNull();
  });

  it("fresh league names: random, a preset, or a custom name that keeps spaces, apostrophes and emoji", () => {
    const d = simSetupDefaults(options);
    expect(simSetupBody(d)).toMatchObject({ random_team_name: true });
    expect(simSetupBody(d)).not.toHaveProperty("team_name");
    expect(simSetupBody({ ...d, nameChoice: "Gridiron Ghosts" })).toMatchObject({ team_name: "Gridiron Ghosts" });
    for (const name of ["Team O'Brien", "The  Big   Show", "Ballers \u{1F3C8}\u{1F525}", "\u00C9quipe Fant\u00F4me"]) {
      const body = simSetupBody({ ...d, nameChoice: SIM_NAME_CUSTOM, name: `  ${name}  ` });
      expect(body.team_name).toBe(name.split(/\s+/).join(" "));
    }
    const long = simSetupBody({ ...d, nameChoice: SIM_NAME_CUSTOM, name: "\u{1F3C8}".repeat(60) });
    expect(Array.from(long.team_name ?? "")).toHaveLength(40);
    expect(simSetupBlock({ ...d, nameChoice: SIM_NAME_CUSTOM, name: "   " })).toMatch(/Type a team name/);
    expect(simSetupBlock({ ...d, nameChoice: SIM_NAME_CUSTOM, name: "Ok" })).toBeNull();
  });

  it("preselects the account's own team and labels league teams for the picker", () => {
    const teams = [
      { roster_id: "1", team_name: "Alpha Squad", owner_name: "bob", wins: 5, losses: 2, ties: 0, points_for: 700, rank: 1, is_you: false },
      { roster_id: "2", team_name: "The Dude's Team \u{1F3C8}", owner_name: "dude", wins: 3, losses: 3, ties: 1, points_for: 600, rank: 4, is_you: true },
    ];
    expect(simPreselectedRosterId({ you_roster_id: "2", teams })).toBe("2");
    expect(simPreselectedRosterId({ you_roster_id: null, teams })).toBe("2");
    expect(simPreselectedRosterId({ you_roster_id: "9", teams })).toBe("");
    expect(simPreselectedRosterId({ you_roster_id: null, teams: teams.map((t) => ({ ...t, is_you: false })) })).toBe("");
    expect(simPreselectedRosterId(null)).toBe("");
    expect(simLeagueTeamLabel(teams[1])).toBe("The Dude's Team \u{1F3C8} \u00B7 dude \u00B7 3-3-1 \u00B7 #4");
    expect(simLeagueTeamLabel({ ...teams[0], wins: 0, losses: 0, rank: 1 })).toBe("Alpha Squad \u00B7 bob \u00B7 no games yet");
    expect(simTeamNameChoices(null).map((c) => c.value)).toEqual([SIM_NAME_RANDOM, SIM_NAME_CUSTOM]);
  });

  it("only offers Sleeper leagues (imported platforms carry a prefix)", () => {
    const rows = [{ league_id: "111", league_name: "A" }, { league_id: "espn:5:2026", league_name: "B" }, { league_id: "mfl:1:2026", league_name: "C" }, { league_id: "", league_name: "D" }];
    expect(simImportableLeagues(rows).map((r) => r.league_id)).toEqual(["111"]);
    expect(simImportableLeagues(null)).toEqual([]);
  });

  it("knows superflex, rec flex, kickers and defenses", () => {
    expect(simSlotAccepts("SUPER_FLEX", "QB")).toBe(true);
    expect(simSlotAccepts("SUPER_FLEX", "K")).toBe(false);
    expect(simSlotAccepts("FLEX", "QB")).toBe(false);
    expect(simSlotAccepts("REC_FLEX", "WR")).toBe(true);
    expect(simSlotAccepts("REC_FLEX", "RB")).toBe(false);
    expect(simSlotAccepts("DEF", "DEF")).toBe(true);
    expect(simSlotAccepts("K", "DEF")).toBe(false);
    expect(simTradable("K")).toBe(false);
    expect(simTradable("DEF")).toBe(false);
    expect(simTradable("QB")).toBe(true);
  });

  it("filters positions and roster needs to what the league plays", () => {
    const std = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K"] as const;
    expect(simPositionsFor([...std])).toEqual(["QB", "RB", "WR", "TE", "K"]);
    expect(simPositionsFor([...std, "DEF"])).toEqual(["QB", "RB", "WR", "TE", "K", "DEF"]);
    expect(simPositionsFor(["QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX"])).toEqual(["QB", "RB", "WR", "TE"]);
    const needs = simRosterNeeds([player("1", "QB")], ["QB", "RB", "FLEX", "SUPER_FLEX", "DEF"]);
    expect(needs.map((n) => n.pos)).toEqual(["QB", "RB", "WR", "TE", "DEF"]);
    expect(needs.find((n) => n.pos === "QB")).toEqual({ pos: "QB", have: 1, starters: 1 });
    expect(needs.find((n) => n.pos === "DEF")).toEqual({ pos: "DEF", have: 0, starters: 1 });
  });

  it("summarizes saved league settings and tolerates older saves", () => {
    expect(simSettingsSummary({ teams: 14, scoring: "half", te_premium: 0.5, superflex: true, include_def: true, include_k: false, start: "league" })).toBe("14 teams · Half PPR · TE premium +0.5 · Superflex · DEF · No kickers · From your league");
    expect(simSettingsSummary({ teams: 12, scoring: "ppr" })).toBe("12 teams · PPR");
    expect(simSettingsSummary(undefined)).toBe("");
    expect(simGameReasonMessage("team_not_found")).toMatch(/Pick it from the list/);
    expect(simGameReasonMessage("def_unavailable")).toMatch(/Advanced options/);
  });

  it("turns the backend's final result (object summary, object champion) into render-safe values", () => {
    const row = (team_id: string, is_you: boolean, playoff_result: string) => ({
      rank: 1, team_id, name: `Team ${team_id}`, is_you, wins: 9, losses: 5, ties: 0, pf: 1500.5, pa: 1400, playoff_result,
    });
    const view = normalizeSimResult({
      champion: { team_id: "3", name: "Team 3" },
      final_standings: [row("3", false, "champion"), row("1", true, "runner_up")],
      grade: {
        letter: "B+", score: 80, grade_points: 87,
        components: [{ key: "record", label: "Record and seeding", score: 70, weight: 0.35 }],
        summary: { record: "9-5", finish: 2, points_rank: 1, playoff_result: "runner_up", lineup_efficiency: 0.93, luck_wins: 0.4, draft_grade: "B" },
      },
      decisions_that_mattered: [],
    });
    expect(view.letter).toBe("B+");
    expect(view.championId).toBe("3");
    expect(view.championName).toBe("Team 3");
    expect(view.mine?.team_id).toBe("1");
    expect(typeof view.summaryText).toBe("string");
    expect(view.summaryText).toBe("Record 9-5, finished 2nd, 1st in points, 93% lineup efficiency, draft grade B.");
  });

  it("tolerates a missing or partial result without throwing", () => {
    for (const raw of [null, undefined, {}, { grade: null, champion: null, final_standings: null, decisions_that_mattered: null }]) {
      const view = normalizeSimResult(raw as never);
      expect(view.letter).toBe("");
      expect(view.summaryText).toBe("");
      expect(view.championName).toBeNull();
      expect(view.standings).toEqual([]);
      expect(view.decisions).toEqual([]);
      expect(view.mine).toBeNull();
    }
    expect(simGradeSummaryText("Solid year.")).toBe("Solid year.");
    expect(simGradeSummaryText({})).toBe("");
    expect(simGradeSummaryText(null)).toBe("");
    expect(normalizeSimResult({ champion: "7", final_standings: [{ team_id: "7", name: "Old", is_you: false } as never] }).championName).toBe("Old");
  });

  it("labels every playoff outcome the engine can store", () => {
    for (const k of ["champion", "runner_up", "semifinal", "lost_round_1", "lost_round_2", "lost_round_3", "missed"]) {
      expect(simPlayoffResultLabel(k)).not.toMatch(/_/);
    }
    expect(simPlayoffResultLabel(undefined)).toBe("");
  });
});

describe("player photo helpers", () => {
  it("uses the payload headshot id, else a numeric Sleeper id, else nothing", () => {
    expect(simHeadshotId({ id: "4046", headshot_id: "4046" })).toBe("4046");
    expect(simHeadshotId({ id: "4046" })).toBe("4046");
    expect(simHeadshotId({ id: "p0001", headshot_id: null })).toBeNull();
    expect(simHeadshotId({ id: "DEF-NYG" })).toBeNull();
    expect(simHeadshotId({ id: "4046", headshot_id: null })).toBeNull();
  });
  it("builds fallback initials, using the team code for a defense", () => {
    expect(simPlayerInitials({ name: "Patrick Mahomes II", pos: "QB", team: "KC" })).toBe("PI");
    expect(simPlayerInitials({ name: "Cher", pos: "WR", team: null })).toBe("C");
    expect(simPlayerInitials({ name: "NYG D/ST", pos: "DEF", team: "NYG" })).toBe("NYG");
    expect(simPlayerInitials({ name: "", pos: "WR", team: null })).toBe("");
  });
  it("builds a subline from a partial brief", () => {
    expect(simPlayerSubline({ team: "KC" })).toBe("KC");
    expect(simPlayerSubline({})).toBe("");
  });
});

describe("lineup slot vs position chip", () => {
  it("repeats only when the slot is the player's own position", () => {
    expect(simSlotRepeatsPosition("RB", "RB")).toBe(true);
    expect(simSlotRepeatsPosition("FLEX", "RB")).toBe(false);
    expect(simSlotRepeatsPosition("SUPER_FLEX", "QB")).toBe(false);
  });
});

describe("home dashboard helpers", () => {
  const row = (you: number | null, opp: number | null) => ({
    you: you == null ? null : ({ projection: you } as SimGamePlayer),
    opp: opp == null ? null : ({ projection: opp } as SimGamePlayer),
  });

  it("formats win chance and tone", () => {
    expect(simWinChanceLabel(0.624)).toBe("62%");
    expect(simWinChanceLabel(0.001)).toBe("1%");
    expect(simWinChanceLabel(1)).toBe("99%");
    expect(simWinChanceLabel(null)).toBe("-");
    expect(simWinChanceTone(0.7)).toBe("success");
    expect(simWinChanceTone(0.1)).toBe("warning"); // a long shot is amber, never red
    expect(simWinChanceTone(0.5)).toBe("accent");
  });

  it("trend text is green up, amber down (never red)", () => {
    expect(simTrendText(6.14)).toEqual({ text: "+6.1", arrow: "▲", tone: "success" });
    expect(simTrendText(-4)).toEqual({ text: "-4.0", arrow: "▼", tone: "warning" });
    expect(simTrendText(0).tone).toBe("muted");
  });

  it("slot rows say who has the edge", () => {
    expect(simRowEdge(row(20, 10))).toBe("you");
    expect(simRowEdge(row(10, 20))).toBe("opp");
    expect(simRowEdge(row(10, 10.4))).toBe("even");
    expect(simRowEdge(row(null, 8))).toBe("opp");
    expect(simRowGap(row(12.34, 10))).toBe(2.3);
  });

  it("counts checklist progress and maps severity to a tone", () => {
    expect(simChecklistProgress([{ done: true }, { done: false }, { done: true }])).toEqual({ done: 2, total: 3 });
    expect(simChecklistProgress(undefined)).toEqual({ done: 0, total: 0 });
    expect(simChecklistTone("ok")).toBe("success");
    expect(simChecklistTone("danger")).toBe("danger");
  });

  it("explains strengths, needs and the cut line", () => {
    expect(simStrengthNeedLine(["RB", "WR"], ["TE"])).toBe("Strong at RB, WR. Needs TE.");
    expect(simStrengthNeedLine([], [])).toBe("");
    expect(simLevelTone("need")).toBe("warning");
    expect(simLevelLabel("ok")).toBe("Solid");
    expect(simMarginLine({ margin: 1, in_playoffs: true, playoff_spots: 6, games_left: 1 })).toBe("1 win clear of the cut line, 1 game left.");
    expect(simMarginLine({ margin: -2, in_playoffs: false, playoff_spots: 6, games_left: 5 })).toBe("2 wins behind the cut line, 5 games left.");
    expect(simMarginLine({ margin: null, in_playoffs: false, playoff_spots: 6, games_left: 5 })).toBe("");
  });

  it("windows the standings around you", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ rank: i + 1, team_id: String(i), name: `T${i}`, is_you: i === 9, wins: 0, losses: 0, ties: 0, pf: 0, pa: 0 }));
    const win = simStandingsWindow(rows, 6);
    expect(win).toHaveLength(6);
    expect(win.some((r) => r.is_you)).toBe(true);
    expect(win[win.length - 1].rank).toBe(12);
    expect(simStandingsWindow(rows.slice(0, 4), 6)).toHaveLength(4);
  });
});

describe("simShortName", () => {
  it("keeps short names whole and abbreviates long ones, keeping suffixes", () => {
    expect(simShortName("Malik Ross")).toBe("Malik Ross");
    expect(simShortName("Marvin Harrison Jr.", 15)).toBe("M. Harrison Jr.");
    expect(simShortName("Christian McCaffrey", 15)).toBe("C. McCaffrey");
    expect(simShortName("Cher", 2)).toBe("Cher");
  });
});

import {
  simMatchupTone,
  simNoticeGlyph,
  simPlayoffOutcomeTone,
  simResultTone,
  simTradeDecisionTone,
  simLineupChangeLine,
  simPlayoffStatusTone,
  simStreakTone,
  simTransactionGlyph,
  simTransactionRoleTone,
} from "./simGame";

describe("sim presentation helpers", () => {
  it("maps transaction kinds to glyph and tone", () => {
    expect(simTransactionGlyph({ type: "trade" })).toEqual({ glyph: "trade", tone: "accent" });
    expect(simTransactionGlyph({ kind: "waiver_claim" })).toEqual({ glyph: "waiver", tone: "success" });
    expect(simTransactionGlyph({ type: "drop" })).toEqual({ glyph: "bust", tone: "warning" });
    expect(simTransactionGlyph({ type: "injury" })).toEqual({ glyph: "injury", tone: "danger" });
    expect(simTransactionGlyph({})).toEqual({ glyph: "stats", tone: "muted" });
  });
  it("tones roles, playoff status, streaks and matchups", () => {
    expect(simTransactionRoleTone("add")).toBe("success");
    expect(simTransactionRoleTone("give")).toBe("muted");
    expect(simPlayoffStatusTone("clinched")).toBe("success");
    expect(simPlayoffStatusTone("eliminated")).toBe("muted");
    expect(simPlayoffStatusTone(undefined)).toBe("muted");
    expect(simStreakTone("W3")).toBe("success");
    expect(simStreakTone("L1")).toBe("muted");
    expect(simStreakTone("")).toBe("muted");
    expect(simNoticeGlyph("danger")).toBe("injury");
    expect(simMatchupTone(null)).toBe("muted");
    // Trailing is never red: favored is green, behind keeps the neutral accent, a bye is amber.
    const wk = (mine: number, theirs: number, extra: object = {}) => ({ your_projection: mine, opponent_projection: theirs, opponent: { team_id: "t", name: "Opp" }, bye: false, ...extra }) as unknown as Parameters<typeof simMatchupTone>[0];
    expect(simMatchupTone(wk(110, 100))).toBe("success");
    expect(simMatchupTone(wk(100, 103))).toBe("accent");
    expect(simMatchupTone(wk(100, 100.4))).toBe("accent");
    expect(simMatchupTone(wk(0, 0, { bye: true }))).toBe("warning");
  });
});

describe("simTradeReducer set (the sheet's Apply)", () => {
  it("replaces a side with the selection, dedupes, and caps at the given max (3 redraft, 4 dynasty)", () => {
    const base = { partner: "7", give: ["a"], get: ["z"] };
    expect(simTradeReducer(base, { type: "set", side: "give", ids: ["a", "b", "b", "c", "d", "e"] }).give).toEqual(["a", "b", "c"]);
    expect(simTradeReducer(base, { type: "set", side: "give", ids: ["a", "b", "c", "d", "e"], max: 4 }).give).toEqual(["a", "b", "c", "d"]);
    expect(simTradeReducer(base, { type: "set", side: "get", ids: [] }).get).toEqual([]);
    expect(simTradeReducer(base, { type: "set", side: "give", ids: ["pick:2027:1:3", "q"], max: 4 }).give).toEqual(["pick:2027:1:3", "q"]);
  });
});

describe("flex position filters", () => {
  it("orders pills QB RB WR TE FLEX SUPERFLEX K DEF from the league's slots", () => {
    const labels = (slots: Parameters<typeof simFilterPositionsFor>[0]) => simFilterPositionsFor(slots).map((o) => o.label);
    expect(labels(["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K"])).toEqual(["QB", "RB", "WR", "TE", "FLEX", "K"]);
    expect(labels(["QB", "RB", "WR", "TE", "SUPER_FLEX", "DEF"])).toEqual(["QB", "RB", "WR", "TE", "FLEX", "SUPERFLEX", "DEF"]);
    expect(labels(["QB", "RB", "WR", "TE"])).toEqual(["QB", "RB", "WR", "TE"]);
  });
  it("matches eligibility the way the server does", () => {
    expect(simPosMatches("RB", "FLEX")).toBe(true);
    expect(simPosMatches("QB", "FLEX")).toBe(false);
    expect(simPosMatches("QB", "SUPER_FLEX")).toBe(true);
    expect(simPosMatches("K", "SUPER_FLEX")).toBe(false);
    expect(simPosMatches("K", "")).toBe(true);
  });
  it("Add to trade seeds: mine give, an AI player picks the partner, free agents cannot be traded; adding is idempotent", () => {
    expect(simTradeSeedFor({ id: "f", owner: { type: "free_agent" } })).toBeNull();
    expect(simTradeSeedFor({ id: "m", owner: { type: "you", team_id: "3" } })).toEqual({ partner: "", give: "m" });
    expect(simTradeSeedFor({ id: "a", owner: { type: "ai", team_id: "7" } })).toEqual({ partner: "7", get: "a" });
    let draft = simApplyTradeSeed({ partner: null, give: [], get: [] }, { partner: "7", get: "a" });
    expect(draft).toEqual({ partner: "7", give: [], get: ["a"] });
    draft = simApplyTradeSeed(simApplyTradeSeed(draft, { partner: "", give: "m" }), { partner: "", give: "m" });
    expect(draft).toEqual({ partner: "7", give: ["m"], get: ["a"] });
    expect(simApplyTradeSeed(draft, { partner: "9", get: "z" })).toEqual({ partner: "9", give: ["m"], get: ["z"] });
    expect(simApplyTradeSeed({ partner: "7", give: ["x"], get: [] }, { partner: "", give: "y" }, 1).give).toEqual(["x"]);
  });
  it("a counter seed replaces both sides with their offer, capped per side", () => {
    const draft = { partner: "2", give: ["old"], get: ["older"] };
    expect(simApplyTradeSeed(draft, { partner: "7", fill: { give: ["m", "pick:2027:1:7"], get: ["a", "a", "b", "c"] } }, 3)).toEqual({ partner: "7", give: ["m", "pick:2027:1:7"], get: ["a", "b", "c"] });
  });
  it("short pick label: year, round, early/mid/late only when the engine knows the slot", async () => {
    const { simPickShortLabel } = await import("./simGame");
    expect(simPickShortLabel({ id: "pick:2027:1:7", slot_hint: "early" })).toBe("2027 Round 1 · Early");
    expect(simPickShortLabel({ id: "pick:2028:3:7", slot_hint: null })).toBe("2028 Round 3");
    expect(simPickShortLabel({ id: "pick:2027:2:7", slot_hint: "late" })).toBe("2027 Round 2 · Late");
  });
});

describe("action deltas and optimistic updates", () => {
  const delta = { status: "in_season" as const, week: 4, can_trade: false, pending: { claims: 1, inbox: 0, lineup_warnings: 0, roster_size: 16, roster_limit: 16, cuts_needed: 0 } };

  it("applies the header slice an action returned", () => {
    const next = simApplyDelta(game(), delta);
    expect(next.pending?.claims).toBe(1);
    expect(next.can_trade).toBe(false);
    expect(next.id).toBe("g1");
  });

  it("keeps the same object when nothing changed and ignores a delta from another week or phase", () => {
    const g = game({ pending: delta.pending, can_trade: false });
    expect(simApplyDelta(g, delta)).toBe(g);
    expect(simApplyDelta(game(), { ...delta, week: 5 }).pending?.claims).toBe(0);
    expect(simApplyDelta(game(), { ...delta, status: "playoffs" }).pending?.claims).toBe(0);
    expect(simApplyDelta(game(), undefined).pending?.claims).toBe(0);
  });

  it("keeps an answered offer in place until its resolved row has played", () => {
    const a = { id: "a" };
    const b = { id: "b" };
    const c = { id: "c" };
    const resolved = { b: { item: b, kind: "accepted" as const, index: 1 } };
    expect(simKeepResolved([a, c], resolved)).toEqual([a, b, c]);
    expect(simKeepResolved([a, b, c], resolved)).toEqual([a, b, c]);
    expect(simKeepResolved([a], resolved)).toEqual([a, b]);
    expect(simKeepResolved([a, c], {})).toEqual([a, c]);
  });

  it("removes an item optimistically and leaves the list alone when it is not there", () => {
    const items = [{ id: "a" }, { id: "b" }];
    expect(simWithout(items, "a")).toEqual([{ id: "b" }]);
    expect(simWithout(items, "zzz")).toBe(items);
  });

  it("shows a queued claim before the server answers", () => {
    const claim = simOptimisticClaim(player("1", "WR"), player("2", "RB"), "FLEX");
    expect(claim).toMatchObject({ id: "pending-1", start_slot: "FLEX" });
    expect(claim.add.id).toBe("1");
    expect(claim.drop?.id).toBe("2");
  });
});

describe("simCounterDeltaLine", () => {
  it("describes the deal in plain words (never the model's number) and both rosters after", () => {
    const line = simCounterDeltaLine({ user_net_before: 5.2, user_net_after: 1, user_net_change: -4.2, asked: ["a"], removed: [], your_roster_after: 17, their_roster_after: 18, roster_limit: 18 });
    expect(line).toBe("A worse deal for you than your offer. Rosters after: you 17/18, them 18/18.");
    expect(simCounterDeltaLine({ user_net_before: 1, user_net_after: 3, user_net_change: 2, asked: [], removed: [], your_roster_after: 17, their_roster_after: 18, roster_limit: 18 })).toMatch(/^A better deal for you/);
    expect(simCounterDeltaLine(null)).toBeNull();
  });

  it("trade block chip: short labels for yours and the AI's, nothing when not blocked; the On the block filter only in a block game", () => {
    expect(simBlockTag({ block: { by: "3", mine: true, looking_for: null, why: "On your block" } })).toEqual({ key: "block", label: "Your block", tone: "accent" });
    expect(simBlockTag({ block: { by: "7", mine: false, looking_for: "RB", why: "Selling depth" } })?.label).toBe("On block");
    expect(simBlockTag({})).toBeNull();
    expect(simStatusOptions(false).some((o) => o.value === "block")).toBe(false);
    expect(simStatusOptions(true).at(-1)).toEqual({ value: "block", label: "On the block" });
  });
});

describe("kickers and defenses in trades", () => {
  it("tradable once the save carries kd_v 1; older saves never trade them", () => {
    expect(simTradableIn({ kd_v: 1 }, "K")).toBe(true);
    expect(simTradableIn({ kd_v: 1 }, "DEF")).toBe(true);
    expect(simTradableIn({}, "K")).toBe(false);
    expect(simTradableIn({ kd_v: 0 }, "DEF")).toBe(false);
    expect(simTradableIn({}, "QB")).toBe(true);
  });
});

describe("simAutoPickConfirmText", () => {
  it("names the public rule for new games and the old rule for saves from before hint_v", () => {
    expect(simAutoPickConfirmText({ hint_v: 1 })).toContain("by ADP");
    expect(simAutoPickConfirmText({})).toBe("Auto-draft the rest of your picks from your queue, then best available and need?");
    expect(simAutoPickConfirmText(undefined)).not.toContain("ADP");
  });
});

describe("simPickSlotText", () => {
  it("reads as words, never a raw pick id", async () => {
    const { simPickSlotText, simPickLabelText } = await import("./simGame");
    expect(simPickSlotText({ season: 2027, round: 4, slot: 8 })).toBe("2027 · 4.08");
    expect(simPickSlotText({ round: 4, slot: 8 })).toBe("R4 P8");
    expect(simPickLabelText({ id: "pick:2027:4:8" })).not.toMatch(/pick:/);
  });

  it("names a pick of the draft being run by its number in all three labels", async () => {
    const { simPickLabelText, simPickShortLabel, simPickChipText } = await import("./simGame");
    const draft = { pick_number: 53, round: 5, in_round: 5, text: "5.05", picks_away: 12, movable: true, why_not: null };
    for (const fn of [simPickLabelText, simPickShortLabel, simPickChipText]) expect(fn({ id: "pick:2027:5:3", draft })).toBe("Pick 5.05");
  });
});

describe("simPreviewBannerVisible", () => {
  const playing = { paywalled: false } as unknown as Parameters<typeof simGamePreviewLine>[0];
  const locked = { paywalled: true } as unknown as Parameters<typeof simGamePreviewLine>[0];
  it("shows the free-season strip on the home tab and in the draft only; a paywalled game keeps it on every tab", () => {
    expect(simPreviewBannerVisible(playing, "home", "week")).toBe(true);
    expect(simPreviewBannerVisible(playing, "team", "draft")).toBe(true);
    for (const tab of ["team", "players", "trades", "league"]) expect(simPreviewBannerVisible(playing, tab, "week")).toBe(false);
    expect(simPreviewBannerVisible(locked, "team", "week")).toBe(true);
    expect(simPreviewBannerVisible(null, "home", "week")).toBe(false);
  });
});

describe("fantasy sim tones are never red for a loss or a negative", () => {
  it("a loss, elimination, miss, long shot, give / drop and losing streak are slate or amber", () => {
    const tones = [
      simResultTone("loss"),
      simPlayoffOutcomeTone("missed"),
      simPlayoffOutcomeTone("lost_round_1"),
      simPlayoffStatusTone("out"),
      simPlayoffStatusTone("eliminated"),
      simStreakTone("L4"),
      simTransactionRoleTone("drop"),
      simTransactionRoleTone("give"),
      simTradeDecisionTone("decline"),
      simLevelTone("need"),
      simWinChanceTone(0.02),
      simTransactionGlyph({ type: "drop" }).tone,
      simTransactionGlyph({ type: "cut" }).tone,
    ];
    for (const tone of tones) expect(tone).not.toBe("danger");
    expect(simResultTone("win")).toBe("success");
    expect(simResultTone("loss")).toBe("muted");
  });
});

describe("deleting a saved Sim game", () => {
  it("tells a Free account plainly that deleting gives no new free season", () => {
    expect(simGameDeletePrompt(false, true)).toContain("does not give you another free season");
    expect(simGameDeletePrompt(false)).toContain("does not give you another free season");
  });
  it("leaves Pro copy unchanged and never claims it for an unknown plan", () => {
    expect(simGameDeletePrompt(true, false)).toBe("Delete this game? It can't be undone.");
    expect(simGameDeletePrompt(undefined)).toContain("If you are on Free");
    expect(simGameDeletePrompt(undefined, true)).toContain("does not give you another free season");
  });
  it("only offers delete-one-to-make-room to Pro, and never promises it with an unknown plan", () => {
    expect(simCanManageGames(true)).toBe(true);
    expect(simCanManageGames(false)).toBe(false);
    expect(simCanManageGames(undefined)).toBe(false);
    expect(simNewGameBlock(3, 3, undefined)).not.toContain("delete one");
  });
});

describe("the one Filters button for the Players list", () => {
  const positions = [{ label: "QB", value: "QB" as const }, { label: "WR", value: "WR" as const }];
  const groups = simFilterGroups({ positions, sorts: SIM_SORT_OPTIONS, statuses: simStatusOptions(false), defaultSort: "projection" });

  it("holds position, show and sort; a fixed status (waivers) drops the show group", () => {
    expect(groups.map((g) => g.id)).toEqual(["pos", "status", "sort"]);
    const waivers = simFilterGroups({ positions, sorts: SIM_SORT_OPTIONS, statuses: null, defaultSort: "projection" });
    expect(waivers.map((g) => g.id)).toEqual(["pos", "sort"]);
  });

  it("counts only what differs from the default, and says it in words", () => {
    expect(simFilterSummary(groups, simFilterValues(groups, { pos: "", status: "", sort: "projection" }))).toBe("");
    const values = simFilterValues(groups, { pos: "WR", status: "available", sort: "overall" });
    expect(values).toEqual({ pos: ["WR"], status: ["available"], sort: ["overall"] });
    expect(simFilterSummary(groups, values)).toBe("WR, Free agents, Sort: Grade");
  });
});

describe("a trade's effect on your own lineup", () => {
  it("says it from your side in plain words, never red", () => {
    expect(simLineupChangeLine({ change: -6.1 })).toEqual({ text: "Your lineup: 6 points a week worse", tone: "warning" });
    expect(simLineupChangeLine({ change: 2.6 })).toEqual({ text: "Your lineup: 3 points a week better", tone: "success" });
    expect(simLineupChangeLine({ change: 0.7 })).toEqual({ text: "Your lineup: 1 point a week better", tone: "success" });
    expect(simLineupChangeLine({ change: -0.2 })).toEqual({ text: "Your lineup: about the same each week", tone: "muted" });
    expect(simLineupChangeLine(null)).toBeNull();
    expect(simLineupChangeLine(undefined)).toBeNull();
  });

  it("their yes is not praise: the decision tone is neutral, not success", () => {
    expect(simTradeDecisionTone("accept")).toBe("accent");
  });
});
