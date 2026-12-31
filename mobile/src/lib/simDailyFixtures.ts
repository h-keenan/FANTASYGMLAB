// Twin file: web-next/src/lib/simDailyFixtures.ts and mobile/src/lib/simDailyFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fixture answers for /v1/sim/daily* (made up, nothing here is real data). The component tests of both platforms use them, and they are
// the answers to intercept to take pictures of every state of the card, the finished result and the board.
import type { DailyBoardResponse, DailyBoardRow, DailyDay, DailyResult, DailyScoring, DailyTodayResponse, DailyYou } from "./simDaily.ts";
import type { RankInfo } from "./simLeagueRanks.ts";
import type { SimDraftPick, SimDraftResponse, SimGame, SimGamePlayer } from "./simGame.ts";

export const DAILY_FIXTURE_NOW = Date.parse("2027-01-05T15:00:00Z");
export const DAILY_GAME_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
export const YESTERDAY_GAME_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

export function dailyRank(points: number): RankInfo {
  const idx = Math.min(14, Math.floor(points / 100));
  const metals = ["Bronze", "Silver", "Gold", "Platinum", "Diamond"] as const;
  const steps = ["III", "II", "I"] as const;
  const floor = idx * 100;
  const top = idx === 14;
  return {
    metal: metals[Math.floor(idx / 3)], step: steps[idx % 3], label: `${metals[Math.floor(idx / 3)]} ${steps[idx % 3]}`, points, step_floor: floor,
    step_ceiling: top ? null : floor + 100, to_next: top ? null : floor + 100 - points,
    next_label: top ? null : `${metals[Math.floor((idx + 1) / 3)]} ${steps[(idx + 1) % 3]}`, top_step: top,
  };
}

function window(dayKey: string, startIso: string): DailyDay {
  const start = Date.parse(startIso);
  return { day_key: dayKey, opens_at: startIso, next_opens_at: new Date(start + 86_400_000).toISOString(), counts_until: new Date(start + 48 * 3_600_000).toISOString() };
}

/** Today is 2027-01-05 (UTC), opened at midnight, so at DAILY_FIXTURE_NOW 15 hours of the 48 are gone. */
export const TODAY_DAY = window("2027-01-05", "2027-01-05T00:00:00Z");
export const YESTERDAY_DAY = window("2027-01-04", "2027-01-04T00:00:00Z");

const openScoring = (day: DailyDay): DailyScoring => ({
  state: "open", counts: null, reason: "not_finished", counts_hours: 48, counts_until: day.counts_until,
  message: "Finish within 48 hours of the day's start to be ranked. A later finish still counts toward your streak but is not ranked.",
});
export const notStartedScoring = (day: DailyDay): DailyScoring => ({
  state: "not_started", counts: null, reason: "not_started", counts_hours: 48, counts_until: day.counts_until,
  message: "Finish the season within 48 hours of the day's start to be ranked on its board.",
});
const rankedScoring = (day: DailyDay): DailyScoring => ({
  state: "ranked", counts: true, reason: "counts", counts_hours: 48, counts_until: day.counts_until, message: "Finished in time, so this season counts on the day's board.",
});
const lateScoring = (day: DailyDay): DailyScoring => ({
  state: "unranked", counts: false, reason: "finished_late", counts_hours: 48, counts_until: day.counts_until,
  message: "Finished more than 48 hours after the day's start. Only seasons finished within 48 hours of the day's start are ranked.",
});

export function dailyResult(over: Partial<DailyResult> = {}): DailyResult {
  return {
    finish: "champion", finish_label: "Champion", wins: 12, losses: 5, ties: 0, points: 2214.6, finished_at: "2027-01-05T13:20:00Z",
    points_change: 10, rank_before: dailyRank(240), rank_after: dailyRank(250), ...over,
  };
}

const notStartedYou: DailyYou = { status: "not_started", game_id: null, team_name: null, result: null };
const playingYou: DailyYou = { status: "playing", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", started_at: "2027-01-05T09:00:00Z", result: null };

function today(over: Partial<DailyTodayResponse> = {}): DailyTodayResponse {
  return {
    ok: true, reason: "", day: TODAY_DAY,
    mode: { key: "takeover", label: "Takeover", blurb: "Take over a ready-made team and play one full season." },
    theme: {
      title: "The Quarterback Room", tier: "strong",
      description: "A deep passing offense and a thin backfield. Lean on the arm and find a runner by midseason.",
      strength: { rank: 3, teams: 12, points_per_week: 131.2, league_average: 122.4, points_vs_average: 8.8 },
    },
    you: notStartedYou, scoring: notStartedScoring(TODAY_DAY), streak: { days: 0, finished_today: false }, yesterday: null, ...over,
  };
}

export const dailyNotStarted = today();
export const dailyRescue = today({
  mode: { key: "rescue", label: "Rescue", blurb: "A weak ready-made team. Turn it around and see how far it goes." },
  theme: { title: "Patch The Holes", tier: "weak", description: "Two good starters and a lot of holes. Work waivers early." },
});
export const dailyPlaying = today({ you: playingYou, scoring: openScoring(TODAY_DAY), streak: { days: 3, finished_today: false } });
export const dailyStarting = today({ you: { ...playingYou, status: "starting" }, scoring: openScoring(TODAY_DAY) });
export const dailyWithYesterday = today({
  you: notStartedYou,
  streak: { days: 2, finished_today: false },
  yesterday: { day: YESTERDAY_DAY, you: { ...playingYou, game_id: YESTERDAY_GAME_ID, started_at: "2027-01-04T20:00:00Z" }, scoring: openScoring(YESTERDAY_DAY) },
});
export const dailyFinished = today({
  you: { status: "finished", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", result: dailyResult() },
  scoring: rankedScoring(TODAY_DAY), streak: { days: 4, finished_today: true },
});
/** Finished and ranked, but the rank row is not written yet. */
export const dailyFinishedPending = today({
  you: { status: "finished", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", result: dailyResult({ points_change: null, rank_before: null, rank_after: null }) },
  scoring: rankedScoring(TODAY_DAY), streak: { days: 1, finished_today: true },
});
/** Finished after the window closed: it keeps the streak but is not ranked. */
export const dailyFinishedLate = today({
  you: { status: "finished", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", result: dailyResult({ finish: "missed", finish_label: "Missed the playoffs", wins: 6, losses: 11, points_change: null, rank_before: null, rank_after: null }) },
  scoring: lateScoring(TODAY_DAY), streak: { days: 1, finished_today: true },
});
/** A finish that lost rank points: a loss is neutral, never red. */
export const dailyFinishedLoss = today({
  you: { status: "finished", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", result: dailyResult({ finish: "missed", finish_label: "Missed the playoffs", wins: 5, losses: 12, points_change: -3, rank_before: dailyRank(240), rank_after: dailyRank(237) }) },
  scoring: rankedScoring(TODAY_DAY),
});
export const dailyAbandoned = today({
  you: { status: "abandoned", game_id: null, team_name: "Lakeside Lumberjacks", result: null },
  scoring: { state: "unranked", counts: false, reason: "game_deleted", counts_hours: 48, counts_until: TODAY_DAY.counts_until, message: "The game was deleted before it was finished. The day's attempt is used and cannot be restarted." },
});

// ------------------------------------------------------------------------------------------------------- Draft day

const draftMode = { key: "draft", label: "Draft day", blurb: "Draft from the same pool as everyone else, then play one full season with your team." };
const draftTheme = {
  title: "Same Board, Your Picks", tier: "draft", description: draftMode.blurb, seat: { pick: 5, teams: 12, rounds: 14 },
};
/** The preview card on a Draft day, before the person has opened the draft: mode, one sentence, the seat and the rounds. */
export const dailyDraftDay = today({ mode: draftMode, theme: draftTheme });
/** Mid-draft: the same card says Continue and the draft room waits where they left it. */
export const dailyDraftPlaying = today({ mode: draftMode, theme: draftTheme, you: playingYou, scoring: openScoring(TODAY_DAY), streak: { days: 3, finished_today: false } });
/** A finished Draft day: the same result block as any other mode. */
export const dailyDraftFinished = today({
  mode: draftMode, theme: draftTheme,
  you: { status: "finished", game_id: DAILY_GAME_ID, team_name: "Lakeside Lumberjacks", result: dailyResult({ finish: "semifinal", finish_label: "Semifinal", wins: 9, losses: 5, points: 1986.4, points_change: 3, rank_before: dailyRank(240), rank_after: dailyRank(243) }) },
  scoring: rankedScoring(TODAY_DAY), streak: { days: 4, finished_today: true },
});

const draftPlayer = (id: string, name: string, pos: SimGamePlayer["pos"], team: string, adp: number, projection: number): SimGamePlayer =>
  ({ id, name, pos, team, age: 25, adp, projection, floor: projection - 5, ceiling: projection + 7, status: "healthy", out_weeks: 0, bye_week: 9, grade: "B+" }) as unknown as SimGamePlayer;

const BOTS = [["1", "Pike Street Owls"], ["2", "Harbor Foxes"], ["3", "Copper Ridge Bison"], ["4", "Granite Lake Otters"]] as const;
const POOL = [
  draftPlayer("p1", "Marcus Hale", "RB", "DEN", 1.4, 19.2), draftPlayer("p2", "Devin Okafor", "WR", "MIN", 2.1, 18.6), draftPlayer("p3", "Jalen Brooks", "WR", "SEA", 3.5, 17.9),
  draftPlayer("p4", "Tyrell Vance", "RB", "ATL", 4.2, 17.4), draftPlayer("p5", "Cole Whitaker", "QB", "BUF", 5.8, 21.3), draftPlayer("p6", "Andre Silva", "TE", "KC", 7.0, 14.1),
];

/**
 * The draft room of a Daily game, mid-draft: your seat (5th of 12) is on the clock, four AI GMs have picked, and there is no pick clock
 * (`draft.clock` is null and the game says `daily: true`, so the screens show "Your pick" instead of a countdown).
 */
export const dailyDraftRoom: SimDraftResponse = {
  ok: true, reason: "",
  game: { id: DAILY_GAME_ID, status: "drafting", week: 0, daily: true } as unknown as SimGame,
  draft: {
    status: "in_progress", pick_no: 5, round: 1, total_picks: 168, on_the_clock: { team_id: "5", name: "Lakeside Lumberjacks", is_you: true },
    your_pick_numbers: [5, 20, 29, 44, 53, 68, 77, 92, 101, 116, 125, 140, 149, 164], picks_until_you: 0, queue: [], clock: null, auto_draft: { on: false, mode: "team" }, your_roster: [],
    picks: BOTS.map(([tid], i): SimDraftPick => ({ pick_no: i + 1, round: 1, team_id: tid, player: POOL[i], adp: POOL[i].adp, value_over_adp: Math.round((i + 1 - (POOL[i].adp ?? 0)) * 10) / 10, auto: false })),
    teams: [...BOTS.map(([team_id, name]) => ({ team_id, name, is_you: false })), { team_id: "5", name: "Lakeside Lumberjacks", is_you: true }],
  },
  available: { items: POOL.slice(4), total: 164, page: 1, page_size: 40 },
  hint: { player: POOL[4], why: "Best available by ADP" },
};
export const dailyStartedNow: DailyTodayResponse = { ...dailyPlaying, created: true };

// ------------------------------------------------------------------------------------------------------- the board

const NAMES = ["Pike Street Owls", "Harbor Foxes", "Lakeside Lumberjacks", "Copper Ridge Bison", "Granite Lake Otters", "Saltmarsh Kestrels", "Northgate Wolves", "Redwood Badgers"];
const FINISHES: [string, string][] = [["champion", "Champion"], ["final", "Lost the final"], ["semifinal", "Semifinal"], ["playoffs", "Made the playoffs"], ["missed", "Missed the playoffs"]];

const PEOPLE = ["pike_owl", "harborfox", "lakeside31", "copper_bison", "otterlake", "saltkestrel", "northwolf", "redbadger"];

export function boardRow(place: number, over: Partial<DailyBoardRow> = {}): DailyBoardRow {
  const [finish, finish_label] = FINISHES[Math.min(4, Math.floor((place - 1) / 2))];
  return {
    place, name: NAMES[(place - 1) % NAMES.length] + (place > NAMES.length ? ` ${place}` : ""), finish, finish_label, wins: Math.max(2, 14 - Math.floor(place / 2)), losses: 3 + Math.floor(place / 2), ties: 0,
    points: 2300 - place * 31.5, is_you: false, public_id: `pub-${place}`, name_hidden: false,
    username: PEOPLE[(place - 1) % PEOPLE.length] + (place > PEOPLE.length ? `_${place}` : ""), ...over,
  };
}

const NOTE = "Seasons finished within 48 hours of the day's start are ranked, so this board can still change until it closes.";

export function dailyBoard(over: Partial<DailyBoardResponse> = {}): DailyBoardResponse {
  const rows = Array.from({ length: 8 }, (_, i) => boardRow(i + 1, i === 2 ? { is_you: true } : {}));
  return {
    ok: true, reason: "", day: TODAY_DAY, which: "today", closes_at: TODAY_DAY.counts_until, note: NOTE, scoring: rankedScoring(TODAY_DAY), rows, page: 1, pages: 1,
    page_size: 25, total: rows.length, top: 100, you: rows[2], ...over,
  };
}

export const dailyBoardPageOne = dailyBoard({ rows: Array.from({ length: 25 }, (_, i) => boardRow(i + 1)), page: 1, pages: 2, total: 40, you: boardRow(31, { is_you: true, name: "Lakeside Lumberjacks" }) });
export const dailyBoardPageTwo = dailyBoard({ rows: Array.from({ length: 15 }, (_, i) => boardRow(i + 26, i === 5 ? { is_you: true, name: "Lakeside Lumberjacks" } : {})), page: 2, pages: 2, total: 40, you: boardRow(31, { is_you: true, name: "Lakeside Lumberjacks" }) });
export const dailyBoardYesterday = dailyBoard({ which: "yesterday", day: YESTERDAY_DAY, closes_at: YESTERDAY_DAY.counts_until, scoring: null, rows: [boardRow(1), boardRow(2, { name_hidden: true, name: "Hidden name", username: "Player", public_id: null })], you: null, total: 2 });
export const dailyBoardEmpty = dailyBoard({ rows: [], total: 0, you: null, page: 1, pages: 1, scoring: null });
