// Twin file: web-next/src/lib/simGauntletFixtures.ts and mobile/src/lib/simGauntletFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fixture answers for /v1/sim/gauntlet* (made up, nothing here is real data). The component tests of both platforms use them, and they are
// the answers to intercept to take pictures of every stage: GET /gauntlet for the card and the page, GET /leagues/{pool league id} for the
// pool table, GET /gauntlet/night/N for the board, GET /gauntlet/results for past Gauntlets.
import type {
  GauntletEnterResponse,
  GauntletField,
  GauntletFinish,
  GauntletLeaveResponse,
  GauntletNightResponse,
  GauntletNightRow,
  GauntletPast,
  GauntletResultsResponse,
  GauntletRules,
  GauntletStateResponse,
  GauntletStep,
  GauntletTimes,
  GauntletYou,
} from "./simGauntlet.ts";
import type { LeagueDayResponse, LeagueStanding } from "./simLeagues.ts";

/** A Tuesday afternoon (UTC) while sign-up is open: it closes the next evening. */
export const GAUNTLET_NOW = Date.parse("2027-01-05T15:00:00Z");
export const POOL_LEAGUE_ID = "daf3d6b8-9391-5108-84ff-749fa02fe146";

export const GAUNTLET_TIMES: GauntletTimes = {
  opens_at: "2027-01-04T00:00:00Z",
  closes_at: "2027-01-06T23:00:00Z",
  starts_at: "2027-01-07T01:00:00Z",
  first_night_at: "2027-01-08T01:00:00Z",
  pool_stage_ends_at: "2027-01-21T01:00:00Z",
  knockout_at: ["2027-01-22T01:00:00Z", "2027-01-23T01:00:00Z", "2027-01-24T01:00:00Z"],
  ends_at: "2027-01-24T01:00:00Z",
};

const rules = (steps: number[] | null): GauntletRules => ({
  pool_size: 10, pool_nights: 14, advance_per_pool: 2, knockout_nights: 3, min_entrants: 20, team_name_max: 40, free: true, steps,
  summary: "Top 2 of each pool go on. Then 3 knockout nights.",
});

const LABELS = [["pools", "Pools"], ["night_1", "Night 1"], ["night_2", "Night 2"], ["night_3", "Night 3"], ["champion", "Champion"]] as const;

/** The ladder for a list of team counts. `counted` is how many steps have people and AI GM counts. */
function ladder(counts: number[], current: number | null, done: number, split: [number, number][] = [], projected = false): GauntletStep[] {
  return counts.map((teams, i) => ({
    key: LABELS[i][0], label: LABELS[i][1], teams, people: split[i]?.[0] ?? null, ai_gms: split[i]?.[1] ?? null,
    status: i < done ? "done" : i === current ? "current" : "upcoming", projected,
  }));
}

const field = (over: Partial<GauntletField> = {}): GauntletField => ({
  people: 1000, ai_gms: 0, teams: 1000, pools: 100, projected: false, people_entered: 1000, basis: "draw", counted_at: null, ...over,
});

const notIn: GauntletYou = { entered: false, left: false, team_name: null, status: "not_entered", pool: null, alive: null, pool_result: null, finish: null };
const entered: GauntletYou = { ...notIn, entered: true, team_name: "Pike Street Owls", status: "entered" };
const pool = (over: Partial<NonNullable<GauntletYou["pool"]>> = {}): NonNullable<GauntletYou["pool"]> => ({
  league_id: POOL_LEAGUE_ID, pool_no: 37, name: "Gauntlet pool 37", team_id: "2", team_name: "Lakeside Lumberjacks", status: "playing", day: 10,
  next_due_at: "2027-01-17T01:00:00Z", started: true, ...over,
});

function state(over: Partial<GauntletStateResponse>): GauntletStateResponse {
  return {
    ok: true, reason: "", state: "pool_stage", season: 0, name: "The Gauntlet", free: true, times: GAUNTLET_TIMES, rules: rules([200, 50, 10, 1]), field: field(),
    ladder: ladder([1000, 200, 50, 10, 1], 0, 0), pools: 100, champion: null, you: notIn, schedule: { pool_day: 10, pool_nights: 14 },
    message: "Pool stage: top 2 of each pool go on.", ...over,
  };
}

/** The picture: 1,000 entered, 200 go on, day 10 of 14, Pool 37, all of them people. */
export const gauntletPoolStage = state({
  you: { entered: true, left: false, team_name: "Lakeside Lumberjacks", status: "in_pools", pool: pool(), alive: true, pool_result: null, finish: null },
  next_night: { night: 0, label: "Pool stage ends", at: GAUNTLET_TIMES.pool_stage_ends_at },
});
/** The same stage with AI GMs in the field: the headline says teams, the line says how many are people. */
export const gauntletPoolStageMixed = state({
  field: field({ people: 640, ai_gms: 360, people_entered: 640 }),
  ladder: ladder([1000, 200, 50, 10, 1], 0, 0, [[640, 360]]),
  you: gauntletPoolStage.you,
  next_night: gauntletPoolStage.next_night,
});
/** In the pool stage but not in the Gauntlet: no pool, no lineup, no button. */
export const gauntletPoolStageWatching = state({ you: notIn, next_night: gauntletPoolStage.next_night });
export const gauntletLeft = state({
  you: { ...notIn, entered: true, left: true, team_name: "Pike Street Owls", status: "left" },
  next_night: gauntletPoolStage.next_night,
});

export const gauntletNone: GauntletStateResponse = { ok: true, reason: "", state: "none", message: "The Gauntlet has not opened yet.", rules: rules(null), you: null, free: true };

const signupField = field({ people: 412, ai_gms: 8, teams: 420, pools: 42, projected: true, people_entered: 412, basis: "signup", counted_at: "2027-01-05T14:59:00Z" });
const signupLadder = ladder([420, 84, 21, 5, 1], null, 0, [], true);
export const gauntletSignup = state({
  state: "signup", field: signupField, ladder: signupLadder, pools: null, rules: rules(null), schedule: { pool_day: 0, pool_nights: 14 },
  message: "Sign-up is open. Free to enter.", needs_more: 0,
});
export const gauntletSignupEntered = state({
  state: "signup", field: signupField, ladder: signupLadder, pools: null, rules: rules(null), schedule: { pool_day: 0, pool_nights: 14 },
  you: entered, message: "Sign-up is open.", needs_more: 0,
});
/** Under the minimum so far: no ladder yet, and how many more are needed. */
export const gauntletSignupShort = state({
  state: "signup", field: field({ people: 12, ai_gms: null, teams: null, pools: null, projected: true, people_entered: 12, basis: "signup" }), ladder: [], pools: null,
  rules: rules(null), schedule: { pool_day: 0, pool_nights: 14 }, message: "Sign-up is open. Free to enter.", needs_more: 8,
});

export const gauntletWaitingDraw = state({
  state: "waiting", field: signupField, ladder: signupLadder, pools: null, rules: rules(null), you: { ...entered, status: "in_pools" },
  schedule: { pool_day: 0, pool_nights: 14 }, message: "Pools are set. The first night is the day after the pools start.",
});
export const gauntletWaitingPools = state({
  state: "waiting", field: field({ people: 412, ai_gms: 8, teams: 420, pools: 42, people_entered: 412 }), ladder: ladder([420, 84, 21, 5, 1], null, 0, [[412, 8]]),
  pools: 42, rules: rules([84, 21, 5, 1]), you: { ...entered, status: "in_pools", pool: pool({ pool_no: 12, name: "Gauntlet pool 12", day: 0, started: false, status: "open" }) },
  schedule: { pool_day: 0, pool_nights: 14 }, message: "Pools are set. The first night is the day after the pools start.",
});

const knockoutField = field({ people: 41, ai_gms: 9, teams: 50, pools: 100, basis: "cut" });
const knockoutLadder = ladder([1000, 200, 50, 10, 1], 2, 2, [[640, 360], [160, 40], [41, 9]]);
export const gauntletKnockout = state({
  state: "knockout", field: knockoutField, ladder: knockoutLadder, rules: rules([200, 50, 10, 1]), schedule: { pool_day: 14, pool_nights: 14 },
  you: {
    entered: true, left: false, team_name: "Lakeside Lumberjacks", status: "alive", pool: pool({ day: 16 }), alive: true,
    pool_result: { rank: 2, wins: 7, losses: 3, ties: 0, advanced: true }, finish: null,
  },
  next_night: { night: 2, label: "Knockout night 2", at: GAUNTLET_TIMES.knockout_at[1] }, message: "Knockout nights: the best scores go on.",
});
export const gauntletKnockoutOut = state({
  ...gauntletKnockout,
  you: {
    ...gauntletKnockout.you!, status: "out", alive: false,
    finish: { season: 0, finish: "night_1", label: "Knockout night 1", place: 88, of: 200, pool_no: 37, pool_rank: 2, team_name: "Lakeside Lumberjacks", record: null,
      counts: { people_entered: 1000, teams: 1000, people_in_field: 160, ai_gms_in_field: 40 } },
  },
});
const champion: GauntletFinish = {
  season: 0, finish: "champion", label: "Champion", place: 1, of: 10, pool_no: 37, pool_rank: 2, team_name: "Lakeside Lumberjacks", record: null,
  counts: { people_entered: 1000, teams: 1000, people_in_field: 10, ai_gms_in_field: 0 },
};
export const gauntletFinished = state({
  state: "finished", field: field({ people: 1, ai_gms: 0, teams: 1, basis: "cut" }), ladder: ladder([1000, 200, 50, 10, 1], null, 5, [[640, 360], [160, 40], [41, 9], [8, 2], [1, 0]]),
  champion: { pool_no: 37, name: "Lakeside Lumberjacks", score: 131.4 },
  you: { entered: true, left: false, team_name: "Lakeside Lumberjacks", status: "champion", pool: pool({ status: "complete", day: 17 }), alive: true, pool_result: { rank: 2, wins: 7, losses: 3, ties: 0, advanced: true }, finish: champion },
  next_night: undefined, message: "The Gauntlet is finished.",
});
export const gauntletFinishedOut = state({
  ...gauntletFinished,
  champion: { pool_no: 4, name: "Harbor Foxes", score: 129.9 },
  you: {
    ...gauntletFinished.you!, status: "out", alive: false,
    finish: { ...champion, finish: "final", label: "Final 10", place: 3, of: 10 },
  },
});
export const gauntletFinishedNoPlay = state({ ...gauntletFinished, champion: { pool_no: 4, name: "Harbor Foxes", score: 129.9 }, you: notIn });

export const gauntletPutOff = state({
  state: "put_off", field: field({ people: 12, ai_gms: null, teams: null, pools: null, projected: false, people_entered: 12, basis: "signup" }), ladder: [], pools: null,
  rules: rules(null), you: { ...entered, status: "put_off" }, schedule: { pool_day: 0, pool_nights: 14 }, put_off: { needed: 20, entered: 12 },
  message: "The Gauntlet was put off this season: it needs at least 20 people and 12 entered. Nobody was entered into a pool and nothing was lost.",
});

export const gauntletTablesMissing: GauntletStateResponse = { ok: false, reason: "gauntlet_unavailable", message: "The Gauntlet is not available yet." };

// ------------------------------------------------------------------------------------------------- enter and leave

export const gauntletEntered: GauntletEnterResponse = { ok: true, reason: "", entered: true, changed: true, team_name: "Pike Street Owls", entrants: 413, message: "You are in The Gauntlet." };
export const gauntletEnterClosed: GauntletEnterResponse = { ok: false, reason: "signup_closed", message: "Sign-up for The Gauntlet has closed." };
export const gauntletLeftBefore: GauntletLeaveResponse = { ok: true, reason: "", left: true, changed: true, message: "You are out of The Gauntlet." };
export const gauntletLeftAfter: GauntletLeaveResponse = { ok: true, reason: "", left: true, changed: true, message: "You are out of The Gauntlet. An AI GM runs your team from the next night." };
export const gauntletLeaveBusy: GauntletLeaveResponse = { ok: false, reason: "starting_now", message: "The Gauntlet is about to start. Try again in a minute." };

// ------------------------------------------------------------------------------------------------- the pool's league page

const TABLE: [string, number, number][] = [
  ["Pike Street Owls", 8, 2], ["Lakeside Lumberjacks", 7, 3], ["Harbor Foxes", 7, 3], ["Copper Ridge Bison", 6, 4], ["Granite Lake Otters", 6, 4],
  ["Saltmarsh Kestrels", 5, 5], ["Northgate Wolves", 4, 6], ["Redwood Badgers", 4, 6], ["Ironbark Ferrets", 3, 7], ["Mossy Creek Herons", 2, 8],
];

export function poolStandings(): LeagueStanding[] {
  return TABLE.map(([name, wins, losses], i) => ({
    rank: i + 1, team_id: String(i + 1), name, wins, losses, ties: 0, pf: 1200 - i * 40, pa: 1000 + i * 25, streak: null, playoff_seed: null,
    playoff_status: i < 2 ? "in" : "out", is_you: i === 1, is_person: i % 3 !== 2,
  }));
}

function poolHome(over: { phase: "regular" | "knockout" | "complete"; week: number; tonight: LeagueDayResponse["tonight"] }): LeagueDayResponse {
  return {
    ok: true, reason: "",
    league: {
      id: POOL_LEAGUE_ID, name: "Gauntlet pool 37", status: over.phase === "complete" ? "complete" : "playing", ranked: false, season_days: 17, day: Math.min(17, over.week),
      week: over.week, phase: over.phase, game_time_utc: "01:00", next_due_at: "2027-01-17T01:00:00Z", commands_close_at: "2027-01-17T00:55:00Z", champion: null, champion_team_id: null,
      kind: "gauntlet",
    },
    you: { team_id: "2", team_name: "Lakeside Lumberjacks", name_hidden: false, mode: "human", roster_size: 16, record: poolStandings()[1] },
    tonight: over.tonight, last_result: null, standings: poolStandings(),
  };
}
export const poolHomeRegular = poolHome({ phase: "regular", week: 10, tonight: { kind: "game", opponent: { team_id: "3", name: "Harbor Foxes", is_person: true }, home: true } });
export const poolHomeKnockout = poolHome({ phase: "knockout", week: 15, tonight: { kind: "knockout", opponent: null } });
export const poolHomeComplete = poolHome({ phase: "complete", week: 17, tonight: null });

// ------------------------------------------------------------------------------------------------- the night board

export function nightRow(rank: number, over: Partial<GauntletNightRow> = {}): GauntletNightRow {
  return {
    rank, pool_no: 3 + rank, team_id: String((rank % 9) + 1), name: `P${3 + rank} T${(rank % 9) + 1}`, is_person: rank % 4 !== 0, is_you: false, score: Math.round((150 - rank * 0.8) * 100) / 100,
    pool_rank: (rank % 2) + 1, advanced: null, line: rank <= 50 ? "advance" : "out", ...over,
  };
}

function board(over: Partial<GauntletNightResponse>): GauntletNightResponse {
  return {
    ok: true, reason: "", night: 2, label: "Knockout night 2", final: false, played: 40, field: 50, keep: 10, cut_line: { after_rank: 10, score: null, next_best_out: null },
    at: "2027-01-23T01:00:00Z", total: 50, page: 1, page_size: 25, items: [], me: null, people: null, ai_gms: null, ...over,
  };
}

const youRow = (rank: number, over: Partial<GauntletNightRow> = {}) => nightRow(rank, { name: "Lakeside Lumberjacks", pool_no: 37, team_id: "2", pool_rank: 2, is_person: true, is_you: true, ...over });
const rows = (from: number, to: number, mark?: GauntletNightRow) => Array.from({ length: to - from + 1 }, (_, i) => (mark && mark.rank === from + i ? mark : nightRow(from + i, { line: from + i <= 10 ? "advance" : "out" })));

/** Provisional: 40 of 50 scored, you are 7th (inside the line). */
export const nightBoardProvisional = board({ items: rows(1, 25, youRow(7, { line: "advance" })), me: youRow(7, { line: "advance" }) });
/** Final: the line is 118.4, you are 14th (4 places outside). */
export const nightBoardFinal = board({
  final: true, played: 50, cut_line: { after_rank: 10, score: 118.4, next_best_out: 117.9 }, people: 41, ai_gms: 9,
  items: rows(1, 25, youRow(14)).map((r) => ({ ...r, advanced: r.rank <= 10 })), me: youRow(14, { advanced: false }),
});
/** Page one of a longer board: you are 37th, not on the page, so your row is pinned. */
export const nightBoardPageOne = board({ field: 60, total: 60, keep: 30, cut_line: { after_rank: 30, score: null, next_best_out: null }, items: rows(1, 25), me: youRow(37, { line: "out" }) });
export const nightBoardPageTwo = board({
  field: 60, total: 60, keep: 30, page: 2, cut_line: { after_rank: 30, score: null, next_best_out: null }, items: rows(26, 50, youRow(37, { line: "out" })), me: youRow(37, { line: "out" }),
});
/** Not played yet: the teams that go through, no scores, and you are not on the board. */
export const nightBoardNotPlayed = board({ played: 0, items: rows(1, 10).map((r) => ({ ...r, score: null })), total: 10, field: 10, me: null });
export const nightBoardNotReady: GauntletNightResponse = { ok: false, reason: "night_not_ready", message: "Knockout night 3 is set after night 2." };
export const nightBoardEmpty = board({ items: [], total: 0, field: 0, played: 0, me: null });

// ------------------------------------------------------------------------------------------------- past Gauntlets

const past = (over: Partial<GauntletPast> = {}): GauntletPast => ({
  season: 0, name: "The Gauntlet", status: "complete", finished_at: "2027-01-24T01:00:00Z", people_entered: 640, teams: 1000, pools: 100, steps: [200, 50, 10, 1],
  champion: { pool_no: 4, team_id: "6", name: "Harbor Foxes", is_person: true, is_you: false, score: 129.9 }, you: null, ...over,
});
export const gauntletResults: GauntletResultsResponse = {
  ok: true, reason: "",
  results: [
    past({ season: 1, finished_at: "2027-04-25T01:00:00Z", you: { ...champion, season: 1, finish: "final", label: "Final 10", place: 3, of: 10 } }),
    past({ season: 0, champion: { pool_no: 37, team_id: "2", name: "Lakeside Lumberjacks", is_person: true, is_you: true, score: 131.4 }, you: champion }),
    past({ season: 2, finished_at: "2027-07-25T01:00:00Z", champion: { pool_no: 9, team_id: "5", name: "P9 T5", is_person: false, is_you: false, score: 120.2 }, you: null }),
  ],
};
export const gauntletResultsEmpty: GauntletResultsResponse = { ok: true, reason: "", results: [] };
