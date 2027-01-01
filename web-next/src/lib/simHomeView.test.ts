import { describe, expect, it } from "vitest";

import type { SimGamePlayer, SimHomeResponse, SimLeagueResponse, SimLeagueRosterTeam, SimStandingRow } from "./simGame";
import {
  simArcModel,
  simBestFits,
  simByeRowView,
  simChecklistChipLabel,
  simCoverRowView,
  simFeedRowView,
  simInjuryRowView,
  simOfferSideLine,
  simRowName,
  simSpotlightPlayerView,
  simSpotlightRowView,
  simTrendRowView,
  simWaiverRowView,
  simOfferRowView,
  simStandingRowView,
  simLeagueStandingRowView,
  simRecapInjuryRowView,
  simRecapWaiverRowView,
  simPickRowView,
  simCoreScorers,
  simFeedFilter,
  simFeedItems,
  simFeedOpenLabel,
  simFeedPreview,
  simFeedTarget,
  simTransactionFeedItem,
  simHeroModel,
  simMilestoneModel,
  simOfferChips,
  simOfferExpiry,
  simParseStreak,
  simPlayoffChip,
  simRivals,
  simShoppers,
  simThisWeekModel,
  simUpsets,
} from "./simHomeView";

const row = (rank: number, id: string, over: Partial<SimStandingRow> = {}): SimStandingRow => ({ rank, team_id: id, name: `Team ${id}`, is_you: false, wins: 3, losses: 2, ties: 0, pf: 500 - rank, pa: 480, ...over });
const p = (id: string, pos: SimGamePlayer["pos"], over: Partial<SimGamePlayer> = {}): SimGamePlayer => ({ id, name: `Player ${id}`, pos, team: "KC", age: 25, adp: 5, projection: 10, floor: 5, ceiling: 20, status: "healthy", out_weeks: 0, ...over }) as SimGamePlayer;
const NAMES = { a: "Alpha", b: "Bravo", c: "Charlie", d: "Delta", e: "Echo", f: "Foxtrot" };

describe("simParseStreak", () => {
  it("parses W/L runs of two or more and ignores the rest", () => {
    expect(simParseStreak("W3")).toMatchObject({ signed: 3, code: "W3", words: "3 wins in a row" });
    expect(simParseStreak("L2")).toMatchObject({ signed: -2, words: "2 losses in a row" });
    expect(simParseStreak("W1")).toBeNull();
    expect(simParseStreak("")).toBeNull();
    expect(simParseStreak(undefined)).toBeNull();
  });
});

describe("simPlayoffChip", () => {
  const s = (over: Partial<NonNullable<SimHomeResponse["standings"]>>) => ({ rows: [], playoff_spots: 6, games_left: 9, your_rank: 2, margin: 1, in_playoffs: true, ...over });
  it("is green when in, amber (never red) when out, and null without a standing", () => {
    expect(simPlayoffChip(s({}))).toEqual({ label: "In +1", tone: "success" });
    expect(simPlayoffChip(s({ in_playoffs: false, margin: -2 }))).toEqual({ label: "Out −2", tone: "warning" });
    expect(simPlayoffChip(s({}), "clinched")).toEqual({ label: "Clinched", tone: "success" });
    expect(simPlayoffChip(s({}), "eliminated")?.tone).toBe("warning");
    expect(simPlayoffChip(null)).toBeNull();
  });
});

describe("simHeroModel", () => {
  it("builds the identity line from home standings, streak and points rank", () => {
    const rows = [row(1, "a", { pf: 600 }), row(2, "me", { is_you: true, wins: 4, losses: 1, pf: 700, pa: 650, streak: "W3", playoff_status: "in" })];
    const hero = simHeroModel({ name: "My Team", home: { standings: { rows, playoff_spots: 6, games_left: 9, your_rank: 2, margin: 1, in_playoffs: true }, dynasty: { season_no: 2, seasons: 3, picks_held: 0, next_pick: null } }, week: 6, regularWeeks: 14 });
    expect(hero).toMatchObject({ name: "My Team", eyebrow: "Season 2 · Week 6 of 14", record: "4-1", rankLabel: "#2 of 2", pointDiff: 50, pointsLine: "1st in points" });
    expect(hero.streak?.signed).toBe(3);
    expect(hero.playoff).toEqual({ label: "In +1", tone: "success" });
  });
  it("falls back to the game's own record and draws nothing it does not have", () => {
    const hero = simHeroModel({ name: "T", home: null, week: 1, regularWeeks: 14, fallbackRecord: { wins: 0, losses: 0, ties: 0 } });
    expect(hero).toMatchObject({ record: "0-0", eyebrow: "Week 1 of 14", rankLabel: null, playoff: null, streak: null, pointsLine: null });
  });
});

describe("simThisWeekModel", () => {
  const home = {
    standings: { rows: [row(2, "me", { is_you: true }), row(3, "opp")], playoff_spots: 6, games_left: 9, your_rank: 2, margin: 1, in_playoffs: true },
    matchup: {
      week: 6, bye: false, kind: "regular" as const,
      opponent: { team_id: "opp", name: "Pythons", record: null, persona: { id: "x", label: "x", blurb: "" } },
      you_projection: 118.4, opp_projection: 109, win_prob: 0.68,
      rows: [
        { slot: "QB" as const, you: p("1", "QB", { projection: 20 }), opp: null },
        { slot: "RB" as const, you: p("2", "RB", { projection: 15 }), opp: null },
        { slot: "WR" as const, you: p("3", "WR", { projection: 9, status: "out" }), opp: null },
        { slot: "K" as const, you: p("4", "K", { projection: 30 }), opp: null },
        { slot: "TE" as const, you: p("5", "TE", { projection: 8 }), opp: null },
      ],
    },
  };
  it("picks the top healthy starters (no kickers), a clamped win chance and a rivalry tag for a neighbour", () => {
    const m = simThisWeekModel(home)!;
    expect(m.faces.map((f) => f.id)).toEqual(["1", "2", "5"]);
    expect(m.winLabel).toBe("68% win");
    expect(m.tag).toBe("Rivalry");
    expect(simThisWeekModel({ ...home, matchup: { ...home.matchup, win_prob: 1 } })!.winLabel).toBe("99% win");
    expect(simThisWeekModel({ matchup: null, standings: undefined })).toBeNull();
  });
});

describe("league feed", () => {
  const league: Pick<SimLeagueResponse, "schedule" | "standings" | "transactions"> = {
    standings: [row(1, "a"), row(2, "b"), row(3, "c"), row(4, "d"), row(5, "e", { streak: "W5" }), row(6, "f")],
    schedule: [
      { week: 2, kind: "regular", games: [{ home: "f", away: "a", home_pts: 121.2, away_pts: 118.9, winner: "f" }, { home: "b", away: "c", home_pts: 100, away_pts: 90, winner: "b" }] },
      { week: 3, kind: "regular", games: [{ home: "e", away: "b", home_pts: 99, away_pts: 98, winner: "e" }] },
    ],
    transactions: [
      { type: "trade", week: 3, team_id: "c", text: "Charlie sends X to Delta for Y", players: [{ role: "give", id: "9", name: "X", pos: "WR" }] },
      { type: "waiver_claim", week: 3, team_id: "d", text: "Delta claims Z" },
      { type: "rules", week: 1, text: "Realism update" },
    ],
  };
  it("finds upsets by the standings gap, newest week first, and only real ones", () => {
    const u = simUpsets(league, NAMES);
    expect(u.map((x) => x.score?.winnerId)).toEqual(["e", "f"]);
    expect(u[1].score).toMatchObject({ winnerRank: 6, loserRank: 1, winnerPts: 121.2 });
    expect(u[1].text).toBe("Foxtrot beat the #1 team");
    expect(simUpsets({ ...league, schedule: [] }, NAMES)).toEqual([]);
  });
  it("builds feed rows from trades, waivers, upsets, your injuries and long streaks; rules rows are not stories", () => {
    const items = simFeedItems({ league, names: NAMES, youId: "me", injuries: [{ player: p("7", "QB", { name: "Joe Burrow" }), out_weeks: 4, starting: true, note: "" }], week: 4 });
    const kinds = items.map((i) => i.kind);
    expect(kinds).toContain("trade");
    expect(kinds).toContain("waiver");
    expect(kinds).toContain("upset");
    expect(kinds).toContain("injury");
    expect(kinds).toContain("streak");
    expect(items.some((i) => i.text.includes("Realism"))).toBe(false);
    const trade = items.find((i) => i.kind === "trade")!;
    expect(trade).toMatchObject({ lead: "Charlie", text: "sends X to Delta for Y" }); // the team is the bold lead, not printed twice
    expect(items[0].week).toBe(4); // newest first: the injury and streak carry the current week
    const inj = items.find((i) => i.kind === "injury")!;
    expect(inj.text).toBe("out 4 weeks, a starter on your team");
    expect(items.find((i) => i.kind === "streak")?.run).toHaveLength(5);
  });
  it("previews three different stories first and filters by kind", () => {
    const items = simFeedItems({ league, names: NAMES, youId: "me", injuries: [{ player: p("7", "QB"), out_weeks: 1, starting: false, note: "" }], week: 4 });
    expect(simFeedPreview(items).map((i) => i.kind)).toEqual(["upset", "trade", "injury"]);
    expect(simFeedPreview(items, 5)).toHaveLength(5);
    expect(simFeedFilter(items, "trade").every((i) => i.kind === "trade")).toBe(true);
    expect(simFeedFilter(items, "all")).toHaveLength(items.length);
    expect(simFeedPreview([])).toEqual([]);
  });
});

describe("feed row targets (what a tap opens)", () => {
  const base = { label: "X", lead: "", text: "", players: [], teamIds: [] as string[] };
  const pl = { role: "get" as const, id: "9", name: "Joe Burrow", pos: "QB" as const };
  it("an injury about one player opens that player; a team-only streak opens the team", () => {
    expect(simFeedTarget({ ...base, kind: "injury", players: [pl], teamIds: ["me"] })).toEqual({ kind: "player", player: pl });
    expect(simFeedTarget({ ...base, kind: "streak", teamIds: ["e"] })).toEqual({ kind: "team", teamId: "e" });
  });
  it("trades, waiver moves and upsets open the story sheet (both teams, players, score), never nothing", () => {
    expect(simFeedTarget({ ...base, kind: "trade", players: [pl], teamIds: ["c"] })).toEqual({ kind: "detail" });
    expect(simFeedTarget({ ...base, kind: "waiver", players: [pl], teamIds: ["d"] })).toEqual({ kind: "detail" });
    expect(simFeedTarget({ ...base, kind: "upset", teamIds: ["f"] })).toEqual({ kind: "detail" });
    expect(simFeedTarget({ ...base, kind: "move", teamIds: [] })).toEqual({ kind: "detail" });
  });
  it("builds a transaction row the same way the feed does and speaks the story then the action", () => {
    const item = simTransactionFeedItem({ type: "trade", week: 3, team_id: "c", text: "Charlie sends X to Delta for Y", players: [pl] }, 2, NAMES);
    expect(item).toMatchObject({ id: "tx:2:3", kind: "trade", label: "Trade", lead: "Charlie", text: "sends X to Delta for Y", week: 3, teamIds: ["c"] });
    expect(simFeedOpenLabel(item)).toBe("Trade. Charlie sends X to Delta for Y. Open story");
    expect(simFeedOpenLabel({ ...base, kind: "injury", label: "Injury", lead: "Joe Burrow", text: "out 4 weeks", players: [pl], teamIds: [] })).toBe("Injury. Joe Burrow out 4 weeks. Open Joe Burrow");
  });
});

describe("simArcModel", () => {
  it("states the margin over the cut and the spots moved honestly, with no history invented", () => {
    const standings = { rows: [row(2, "me", { is_you: true, rank_delta: 3 })], playoff_spots: 6, games_left: 8, your_rank: 2, margin: 1, in_playoffs: true };
    expect(simArcModel({ standings }, 6)).toMatchObject({ rank: 2, rankDelta: 3, line: "1 win over the cut · 8 games left", gamesLeft: 8 });
    expect(simArcModel({ standings: { ...standings, margin: -2, rows: [row(9, "me", { is_you: true })] } }, 6)?.rankDelta).toBeNull();
    expect(simArcModel({ standings: { ...standings, margin: -2 } }, 6)?.line).toBe("2 wins behind the cut · 8 games left");
    expect(simArcModel({ standings: undefined }, 6)).toBeNull();
  });
});

describe("simMilestoneModel", () => {
  const ach = (id: string, over: Record<string, unknown> = {}) => ({ id, key: id, scope: "season", rarity: "rare", tone: "good", icon: "trophy", name: id, detail: "", unlocked: true, season_no: 1, year: null, season_label: "", week: 1, at: 101, progress: null, tier: null, player: null, ...over });
  it("shows the newest unlock with the nearest locked badge as Next, else the nearest locked one", () => {
    const m = simMilestoneModel({ items: [ach("First Place", { at: 105 }), ach("Old", { at: 101 }), ach("Hot Streak", { unlocked: false, at: null, progress: { current: 4, target: 5, text: "4 of 5" } })] } as never);
    expect(m).toMatchObject({ eyebrow: "New milestone · Rare", name: "First Place", next: "Next: Hot Streak, 4 of 5", unlocked: true });
    const locked = simMilestoneModel({ items: [ach("Hot Streak", { unlocked: false, at: null, progress: { current: 4, target: 5, text: "4 of 5" } })] } as never);
    expect(locked).toMatchObject({ eyebrow: "Next milestone · Rare", unlocked: false });
    expect(simMilestoneModel({ items: [] })).toBeNull();
    expect(simMilestoneModel(undefined)).toBeNull();
  });
});

describe("simRivals and simCoreScorers", () => {
  const rows = [row(1, "a"), row(2, "me", { is_you: true }), row(3, "c"), row(4, "d")];
  it("names the next opponent, the spots above and below, and who beat you", () => {
    const r = simRivals({
      standings: rows, youId: "me", nextOpponentId: "d", names: NAMES, limit: 4,
      schedule: [{ week: 2, kind: "regular", games: [{ home: "me", away: "a", home_pts: 101, away_pts: 112, winner: "a" }] }],
    });
    expect(r.map((x) => `${x.tag}:${x.teamId}`)).toEqual(["Rival:d", "Ahead:a", "Chasing:c"]);
    const revenge = simRivals({ standings: rows, youId: "me", nextOpponentId: "d", names: NAMES, limit: 5, schedule: [{ week: 2, kind: "regular", games: [{ home: "me", away: "b", home_pts: 101, away_pts: 112, winner: "b" }] }] });
    expect(revenge.find((x) => x.tag === "Revenge")).toMatchObject({ teamId: "b", line: "Beat you 112-101 in Wk 2" });
    expect(simRivals({ standings: [], youId: "me" })).toEqual([]);
  });
  it("ranks core scorers by ppg, skipping kickers, defenses and players with no games", () => {
    const core = simCoreScorers([p("1", "WR", { ppg: 12, games: 5 }), p("2", "RB", { ppg: 20, games: 5 }), p("3", "K", { ppg: 30, games: 5 }), p("4", "QB", { ppg: 25, games: 0 }), p("5", "TE", { ppg: 9, games: 5 })], 2);
    expect(core.map((x) => x.id)).toEqual(["2", "1"]);
  });
});

describe("trades helpers", () => {
  const team = (over: Partial<SimLeagueRosterTeam>): SimLeagueRosterTeam => ({ team_id: "x", name: "X", is_you: false, persona: { id: "p", label: "Passive", blurb: "" }, record: null, power_rank: 1, avg_age: 25, roster_size: 10, positions: [], strengths: [], needs: [], surplus: [], top_assets: [], players: [], ...over });
  it("lists shoppers needing first, then sellers, then postures", () => {
    const s = simShoppers([
      { team_id: "1", name: "Rebuilders", stance: "rebuilding", looking_for: null, needs: [], items: [] },
      { team_id: "2", name: "Sellers", stance: "balanced", looking_for: null, needs: [], items: [{ asset: p("9", "WR"), why: "" }] },
      { team_id: "3", name: "Needy", stance: "contending", looking_for: "QB", needs: ["QB"], items: [] },
      { team_id: "4", name: "Nothing", stance: "balanced", looking_for: null, needs: [], items: [] },
    ]);
    expect(s.map((x) => `${x.name}:${x.chip.label}`)).toEqual(["Needy:Needs QB", "Sellers:Selling WR", "Rebuilders:Rebuilding"]);
  });
  it("finds best fits both ways from needs and surplus", () => {
    const me = team({ is_you: true, name: "Me", team_id: "me", needs: ["RB"], surplus: ["QB"], positions: [{ pos: "QB", rank: 1, teams: 12, level: "strength", depth: 2, starters: 1, strength: 9 }], players: [p("q1", "QB", { projection: 20 }), p("q2", "QB", { name: "Burrow", projection: 15 })] });
    const needy = team({ team_id: "s", name: "Scaries", needs: ["QB"] });
    const rich = team({ team_id: "w", name: "Wolves", surplus: ["RB"], players: [p("r1", "RB", { projection: 18 }), p("r2", "RB", { name: "Taylor", projection: 14 })] });
    const fits = simBestFits([me, needy, rich]);
    expect(fits).toHaveLength(2);
    expect(fits[0]).toMatchObject({ direction: "give", teamId: "s", lead: "Scaries need a QB." });
    expect(fits[0].text).toBe("You have Burrow as QB2.");
    expect(fits[1]).toMatchObject({ direction: "get", teamId: "w", lead: "Wolves have surplus RBs." });
    expect(simBestFits([needy])).toEqual([]);
  });
  it("chips an offer with the projection change, filled needs and thinned depth, without a trade value", () => {
    const me = { needs: ["RB"] as never, surplus: ["QB"] as never };
    const chips = simOfferChips({ you_give: [p("1", "WR", { projection: 10 })], you_get: [p("2", "RB", { projection: 12.5 })], via_block: true }, me, { needs: ["WR"] as never });
    expect(chips.map((c) => c.label)).toEqual(["proj", "Fills RB need", "WR depth −1", "They need WR"]);
    expect(chips[0].delta).toBe(2.5);
    expect(chips.some((c) => /value/i.test(c.label))).toBe(false);
    expect(simOfferChips({ you_give: [{ id: "k", kind: "pick", pos: "PICK" }], you_get: [{ id: "k2", kind: "pick", pos: "PICK" }] }, me, undefined)).toEqual([]);
  });
  it("words the offer expiry", () => {
    expect(simOfferExpiry(5, 4)).toBe("Expires in 1 week");
    expect(simOfferExpiry(7, 4)).toBe("Expires in 3 weeks");
    expect(simOfferExpiry(4, 4)).toBe("Expires this week");
  });
});

describe("Home rows on the kit", () => {
  it("builds a standings row with rank, streak, record and the cut flag", () => {
    const v = simStandingRowView(row(4, "d", { is_you: true, streak: "W1", wins: 6, losses: 4 }), 4, "In the hunt");
    expect(v.title).toBe("Team d (you)");
    expect(v.subtitle).toBe("Rank 4 · W1");
    expect(v.value).toBe("6-4");
    expect(v.cut).toBe(true);
    expect(v.spoken).toContain("In the hunt");
    expect(simStandingRowView(row(5, "e"), 4).subtitle).toBe("Rank 5");
    expect(simStandingRowView(row(5, "e"), 4).cut).toBe(false);
  });
  it("builds an offer row with give, get and expiry", () => {
    const v = simOfferRowView({ from: { team_id: "x", name: "Rain City" } as never, you_give: [p("1", "RB", { name: "J. Cook" })], you_get: [p("2", "WR", { name: "C. Lamb" }), p("3", "TE", { name: "T. Kelce" })], expires_week: 6 });
    expect(v.title).toBe("Rain City");
    expect(v.subtitle).toBe("Give J. Cook. Get C. Lamb, T. Kelce");
    expect(v.value).toBe("wk 6");
    expect(v.spoken).toMatch(/Open trades$/);
  });
  it("labels the to-do chip", () => {
    expect(simChecklistChipLabel({ done: true, severity: "danger" })).toBe("Done");
    expect(simChecklistChipLabel({ done: false, severity: "danger" })).toBe("Fix");
    expect(simChecklistChipLabel({ done: false, severity: "accent" })).toBe("New");
    expect(simChecklistChipLabel({ done: false, severity: "warning" })).toBe("To do");
  });
});

describe("Home lower modules on the kit", () => {
  const face = (id: string, name: string, pos = "WR", team: string | null = "CIN"): SimGamePlayer => ({ ...p(id, pos as SimGamePlayer["pos"], { name }), team });
  it("short names, never the full one", () => {
    expect(simRowName({ name: "Wally Wire" })).toBe("W. Wire");
  });
  it("builds a waiver row with the gain, its timing and the first reason", () => {
    const v = simWaiverRowView({ player: face("9", "Wally Wire", "RB", null), gain_now: 7.5, gain_ros: 1, reasons: ["Covers Hurt Harry", "Second"] });
    expect(v.title).toBe("W. Wire");
    expect(v.subtitle).toBe("RB · FA · Covers Hurt Harry");
    expect(v.value).toBe("▲ +7.5");
    expect(v.valueLabel).toBe("this week");
    expect(simWaiverRowView({ player: face("9", "Wally Wire"), gain_now: 1, gain_ros: 3, reasons: ["A", "B"] }, true).subtitle).toBe("WR · CIN · A · B");
  });
  it("builds bye, cover, injury, trend and spotlight rows", () => {
    expect(simByeRowView({ player: face("1", "Ja Chase"), week: 7, weeks_away: 0, message: "Bye now", pos_label: "WR1", covered: false }).badge).toBe("This week");
    expect(simByeRowView({ player: face("1", "Ja Chase"), week: 7, weeks_away: 2, message: "Bye soon", pos_label: "WR1", covered: true }).badge).toBe("Week 7");
    const cover = simCoverRowView({ ...face("2", "Tee Higgins"), projection: 12.34, projection_note: null }, "Covers");
    expect(cover.value).toBe("12.3");
    expect(cover.valueLabel).toBe("proj");
    expect(simCoverRowView({ ...face("2", "Tee Higgins"), projection: null, projection_note: "bye" }).valueLabel).toBeUndefined();
    const inj = simInjuryRowView({ player: { ...face("3", "Hurt Harry"), injury: "Knee" }, out_weeks: 3, starting: true, note: "n" });
    expect(inj.subtitle).toBe("In your lineup");
    expect(inj.badge).toContain("Knee");
    expect(simInjuryRowView({ player: face("3", "Hurt Harry"), out_weeks: 2, starting: false, note: "Bench depth" }).badge).toBe("Out 2 wk");
    const t = simTrendRowView({ player: face("4", "Hot Hank"), last_week: 21.04, delta: 6.2 });
    expect(t.value).toBe("21.0");
    expect(t.subtitle).toBe("WR · CIN · ▲ +6.2 vs proj");
    expect(simSpotlightRowView({ week: 5, headline: "H", text: "T", team_a: { name: "A" }, team_b: { name: "B" } }).value).toBe("Wk 5");
    expect(simSpotlightPlayerView({ ...face("5", "Cee Lamb"), role: "get" }).badge).toBe("get");
    expect(simFeedRowView({ lead: "A", text: "b", label: "Trade", week: 3 }, true).badge).toBe("Wk 3");
    expect(simFeedRowView({ lead: "", text: "b", label: "Trade", week: null }).title).toBe("b");
  });
  it("builds League standings, recap and pick rows", () => {
    const st = simLeagueStandingRowView(row(2, "me", { is_you: true, streak: "W3", pf: 700, pa: 650.5 }), 4, "Clinched");
    expect(st.title).toBe("Team me (you)");
    expect(st.subtitle).toBe("Rank 2 · W3 · 700.0 PF · 650.5 PA");
    expect(st.valueLabel).toBe("Clinched");
    expect(simLeagueStandingRowView(row(1, "a"), 4).valueLabel).toBeUndefined();
    const inj = simRecapInjuryRowView({ player: face("3", "Hurt Harry"), weeks: 3, injury: "Knee", is_yours: true });
    expect(inj.badge).toContain("Knee");
    expect(inj.subtitle).toBe("WR · CIN · Your team");
    const won = simRecapWaiverRowView({ add: face("9", "Wally Wire"), ok: true, drop: face("8", "Dan Drop") });
    expect(won.badge).toBe("Won");
    expect(won.subtitle).toBe("WR · CIN · drops D. Drop");
    expect(simRecapWaiverRowView({ add: face("9", "Wally Wire"), ok: false, reason: "lost_priority" }).subtitle).toBe("WR · CIN · lost priority");
    const auto = simRecapWaiverRowView({ add: face("9", "Wally Wire"), ok: true, auto: true, note: "Auto-manage added Wally Wire (K) because a starter is on his bye and nobody on your roster could fill the spot." });
    expect(auto.badge).toBe("Auto");
    expect(auto.subtitle).toBe("Auto-manage added Wally Wire (K) because a starter is on his bye and nobody on your roster could fill the spot.");
    const pick = simPickRowView({ id: "pick:2027:1:t1", season: 2027, round: 1, orig_team_id: "t1", orig_team_name: "Me", own: true, owner: "t1", slot_hint: null } as never, null);
    expect(pick.badge).toBe("R1");
    expect(pick.label).toBe(pick.title);
  });
});

describe("simOfferSideLine", () => {
  it("lists players as J. Surname and picks as the short label, never clipped text", () => {
    const pick = { id: "pick:2027:1:t1", kind: "pick", pos: "PICK", season: 2027, round: 1, slot_hint: "early" };
    expect(simOfferSideLine([{ id: "p1", name: "Ja'Marr Chase", pos: "WR" } as never, pick as never])).toBe("J. Chase, 2027 Round 1 · Early");
    expect(simOfferSideLine([])).toBe("Nothing");
  });
});
