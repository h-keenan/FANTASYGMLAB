// Twin file: web-next/src/lib/simFriendWaiversFixtures.ts and mobile/src/lib/simFriendWaiversFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Made-up server answers for the waiver pages (the same shapes as docs/fantasy-sim-api.md, "Waiver rules"). The tests build every state from
// these, and a picture of each state is taken by rendering a page with them: the rules page with Bidding chosen (and with Rolling order), the
// claim sheet with a bid, the pending claims with the budget left, and the results with the winning bids. No real people, teams or league ids.
import { LOBBY_RULES_AS_HOST } from "./simFriendCommissionerFixtures.ts";
import type { LobbyRules } from "./simFriendRules.ts";
import type { LeagueFreeAgentsResponse, LeagueLineupResponse, LeaguePlayer } from "./simLeagues.ts";
import type { LeagueWire, LobbyWaiver, WaiverLog } from "./simFriendWaivers.ts";
import type { SimLobby } from "./simLobby.ts";

const person = (id: string, name: string, pos: LeaguePlayer["pos"], team: string, grade: LeaguePlayer["grade"], status: LeaguePlayer["status"] = "healthy"): LeaguePlayer => ({
  id, headshot_id: null, name, pos, team, status, grade, grade_range: null, grade_uncertain: false,
});

export const WAIVER_CHOICES: LobbyWaiver["choices"] = [
  { id: "worst", text: "Worst record first", detail: "The team with the worst record settles its claims first, every week." },
  { id: "rolling", text: "Rolling order", detail: "The order starts with the last team to pick in the draft. A team that wins a claim goes to the back." },
  { id: "bidding", text: "Bidding (FAAB)", detail: "Every team has a season budget and puts a hidden bid on a claim. The highest bid wins and pays its bid." },
];

export const WAIVER_DEFAULT: LobbyWaiver = { current: "worst", budget: null, text: "Worst record first", editable: true, choices: WAIVER_CHOICES, budgets: [100, 200] };
export const WAIVER_BIDDING: LobbyWaiver = { ...WAIVER_DEFAULT, current: "bidding", budget: 100, text: "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins" };
export const WAIVER_ROLLING: LobbyWaiver = { ...WAIVER_DEFAULT, current: "rolling", text: "Rolling order: a team that wins a claim goes to the back" };

const rulesWith = (waiver: LobbyWaiver): LobbyRules => ({ ...(LOBBY_RULES_AS_HOST.rules as LobbyRules), waiver });

/** The commissioner's rules page: the lobby with the default waiver rule picked. */
export const LOBBY_WAIVER_DEFAULT: SimLobby = { ...LOBBY_RULES_AS_HOST, rules: rulesWith(WAIVER_DEFAULT) };
/** The rules page with Bidding chosen (a 100 budget). */
export const LOBBY_WAIVER_BIDDING: SimLobby = { ...LOBBY_RULES_AS_HOST, rules: rulesWith(WAIVER_BIDDING) };
export const LOBBY_WAIVER_ROLLING: SimLobby = { ...LOBBY_RULES_AS_HOST, rules: rulesWith(WAIVER_ROLLING) };
/** A member (not the commissioner) reading the same rule before joining the draft. */
export const LOBBY_WAIVER_AS_MEMBER: SimLobby = { ...LOBBY_WAIVER_BIDDING, is_host: false, rules: rulesWith({ ...WAIVER_BIDDING, editable: false }) };

export const WIRE_BIDDING: LeagueWire = { mode: "bidding", budget_total: 100, budget_left: 12, text: "12 of 100 left" };
export const WIRE_BIDDING_FRESH: LeagueWire = { mode: "bidding", budget_total: 100, budget_left: 100, text: "100 of 100 left" };
export const WIRE_ROLLING: LeagueWire = { mode: "rolling", place: 3, of: 8, text: "3rd in the claim order" };

const MINE: LeaguePlayer[] = [
  person("q1", "Quinn Parker", "QB", "KC", "B+"), person("r1", "Rory Banks", "RB", "MIA", "A-"), person("w1", "Wes Hill", "WR", "SEA", "B"),
  person("t1", "Tom Grant", "TE", "DEN", "C"), person("t2", "Tad Wells", "TE", "CHI", "D"),
];

/** The pending claims with the budget left: two claims, her first choice a big bid. */
export const LINEUP_BIDDING: LeagueLineupResponse = {
  ok: true, reason: "", week: 9, set_by_hand: false,
  slots: [{ slot: "QB", player: MINE[0] }, { slot: "RB", player: MINE[1] }, { slot: "WR", player: MINE[2] }, { slot: "TE", player: MINE[3] }],
  bench: [MINE[4]],
  claims: [
    { id: "c10", add: person("w9", "Wade Moss", "WR", "BUF", "B"), drop: MINE[4], start_slot: null, bid: 9 },
    { id: "c11", add: person("f3", "Flynn Hart", "TE", "LAR", "C+"), drop: null, start_slot: null, bid: 4 },
  ],
  wire: WIRE_BIDDING,
};

export const LINEUP_ROLLING: LeagueLineupResponse = { ...LINEUP_BIDDING, claims: LINEUP_BIDDING.claims.map((c) => ({ id: c.id, add: c.add, drop: c.drop, start_slot: c.start_slot })), wire: WIRE_ROLLING };
/** A league on the default rule: no `wire`, no `bid`. */
export const LINEUP_DEFAULT: LeagueLineupResponse = { ...LINEUP_ROLLING, wire: undefined };

const FREE = [person("f1", "Finn Ross", "WR", "NYJ", "B+"), person("f2", "Fox Dale", "RB", "LV", "B"), person("f3", "Flynn Hart", "TE", "LAR", "C+")];

/** The players page whose claim sheet carries a bid: 12 of 100 left. */
export const FREE_AGENTS_BIDDING: LeagueFreeAgentsResponse = {
  ok: true, reason: "", week: 9, total: 3, page: 1, page_size: 25,
  items: FREE.map((p) => ({ ...p, claim_queued: false })),
  roster: { size: 15, limit: 16, drop_candidates: MINE.map((p, i) => ({ ...p, starting: i < 4, being_dropped: false })) },
  wire: WIRE_BIDDING,
};
export const FREE_AGENTS_ROLLING: LeagueFreeAgentsResponse = { ...FREE_AGENTS_BIDDING, wire: WIRE_ROLLING };
export const FREE_AGENTS_DEFAULT: LeagueFreeAgentsResponse = { ...FREE_AGENTS_BIDDING, wire: undefined };

/** The results with the winning bids, and what happened to the viewer's own claims in the last game. */
export const WAIVER_LOG_BIDDING: WaiverLog = {
  ok: true, reason: "", week: 9, mode: "bidding", you: WIRE_BIDDING,
  last_night: {
    week: 8,
    claims: [
      { add: person("w8", "Wade Moss", "WR", "BUF", "B"), drop: null, ok: true, text: "", bid: 31 },
      { add: person("r7", "Reid Cole", "RB", "GB", "B-"), drop: null, ok: false, text: "Another team got him first", bid: 6 },
    ],
  },
  items: [
    { week: 8, team_id: "t1", team_name: "Sunday Crew", is_you: true, add: person("w8", "Wade Moss", "WR", "BUF", "B"), drop: null, bid: 31 },
    { week: 8, team_id: "t2", team_name: "Blitz Bros", is_you: false, add: person("k1", "Ivan Pruitt", "K", "BAL", "C"), drop: person("k0", "Cal Dorn", "K", "TEN", "D"), bid: 2 },
    { week: 7, team_id: "t5", team_name: "Waiver Wolves", is_you: false, add: person("d1", "Rams D", "DEF", "LAR", "B"), drop: null, bid: 0 },
  ],
};
export const WAIVER_LOG_ROLLING: WaiverLog = {
  ...WAIVER_LOG_BIDDING, mode: "rolling", you: WIRE_ROLLING,
  last_night: { week: 8, claims: [{ add: person("w8", "Wade Moss", "WR", "BUF", "B"), drop: null, ok: true, text: "" }] },
  items: WAIVER_LOG_BIDDING.items.map((i) => ({ week: i.week, team_id: i.team_id, team_name: i.team_name, is_you: i.is_you, add: i.add, drop: i.drop })),
};
export const WAIVER_LOG_EMPTY_BIDDING: WaiverLog = { ...WAIVER_LOG_BIDDING, last_night: { week: 8, claims: [] }, items: [] };
