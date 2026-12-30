// Fixture answers for /v1/sim/leagues* (web only). Used by the league page tests and handy for review pictures: intercept the
// requests of a running site and answer with these (see docs in the PR notes). Names are made up; nothing here is real data.
import type {
  LeagueDayResponse,
  LeagueFreeAgentsResponse,
  LeagueLineupResponse,
  LeagueListResponse,
  LeagueLobbyResponse,
  LeaguePlayer,
  LeagueStanding,
  LeagueSummary,
} from "./simLeagues";
import type { BoardEntry, LeaderboardResponse, LeagueResultView, MyRankResponse, ProfileResponse, PublicProfile, RankInfo, RankTwists } from "./simLeagueRanks";
import type { LeagueTwist } from "./simLeagues";

export const FIXTURE_NOW = Date.parse("2027-01-05T15:00:00Z");

export function leagueSummary(over: Partial<LeagueSummary> = {}): LeagueSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Ranked Jan 4", ranked: true, status: "open", teams: 12, season_days: 17, cadence_hours: 24,
    people: 7, ai_seats: 5, seats_open: 5, opens_at: "2027-01-04T00:00:00Z", starts_at: "2027-01-10T01:00:00Z", game_time_utc: "01:00",
    is_member: false, team_name: null, name_hidden: false, day: 0, next_due_at: "2027-01-10T01:00:00Z", ...over,
  };
}

/** A season twist as the server sends it (season 2 of the rotation), and the rank page's "this season and next" block. */
export const superflexTwist: LeagueTwist = { id: "superflex", name: "Superflex", text: "One extra starting spot that a quarterback can fill, so quarterbacks matter more." };
export const shortBenchTwist: LeagueTwist = { id: "short_bench", name: "Short bench", text: "Only 5 bench spots instead of 8, so every roster spot counts." };
export const rankTwists: RankTwists = { this: superflexTwist, next: { id: "te_bonus", name: "Tight end bonus", text: "Tight ends score an extra half point for every catch.", starts_on: "2027-02-15" } };

export const openList: LeagueListResponse = { ok: true, reason: "", leagues: [leagueSummary()] };
export const emptyList: LeagueListResponse = { ok: true, reason: "", leagues: [] };

export function lobby(over: Partial<LeagueLobbyResponse> = {}): LeagueLobbyResponse {
  const names = ["Lakeside Lumberjacks", "Harbor Foxes", "Pike Street Owls", "Copper Ridge Bison"];
  return {
    ok: true, reason: "", league: leagueSummary({ is_member: true, team_name: names[0], people: 4, ai_seats: 8, seats_open: 8 }),
    lobby: {
      people: 4, ai_seats: 8,
      seats: [
        ...names.map((name, i) => ({ seat: i + 1, kind: "person" as const, name, is_you: i === 0, name_hidden: false })),
        ...Array.from({ length: 8 }, (_, i) => ({ seat: i + 5, kind: "ai" as const, name: null, is_you: false, name_hidden: false })),
      ],
    },
    ...over,
  };
}

const TEAMS = ["Pike Street Owls", "Harbor Foxes", "Lakeside Lumberjacks", "Copper Ridge Bison", "Granite Lake Otters", "Saltmarsh Kestrels", "Northgate Wolves", "Redwood Badgers", "Ironbark Ferrets", "Mossy Creek Herons", "Tidewater Cranes", "Vale Street Comets"];
export function standings(): LeagueStanding[] {
  return TEAMS.map((name, i) => ({
    rank: i + 1, team_id: String(i + 1), name, wins: 8 - Math.floor(i / 2), losses: 1 + Math.floor(i / 2), ties: 0, pf: 900 - i * 20, pa: 800 + i * 10, streak: "W1",
    playoff_seed: i < 6 ? i + 1 : null, playoff_status: null, is_you: name === "Lakeside Lumberjacks", is_person: i % 3 === 0 || name === "Lakeside Lumberjacks",
  }));
}

export function day(over: Partial<LeagueDayResponse> = {}): LeagueDayResponse {
  const rows = standings();
  return {
    ok: true, reason: "",
    league: { id: "11111111-1111-4111-8111-111111111111", name: "Ranked Jan 4", status: "playing", ranked: true, season_days: 17, day: 9, week: 9, phase: "regular", game_time_utc: "01:00", next_due_at: "2027-01-06T01:00:00Z", commands_close_at: "2027-01-06T00:55:00Z", champion: null, champion_team_id: null },
    you: { team_id: "3", team_name: "Lakeside Lumberjacks", name_hidden: false, mode: "human", roster_size: 16, record: rows[2] },
    tonight: { kind: "game", opponent: { team_id: "8", name: "Redwood Badgers", is_person: false }, home: true },
    last_result: { week: 8, kind: "regular", you: { opponent: "Pike Street Owls", your_pts: 118, opp_pts: 104, result: "win" } },
    standings: rows,
    ...over,
  };
}

export const player = (id: string, name: string, pos: LeaguePlayer["pos"], grade: LeaguePlayer["grade"], status: LeaguePlayer["status"] = "healthy"): LeaguePlayer => ({ id, headshot_id: null, name, pos, team: "KC", status, grade, grade_range: null, grade_uncertain: false });

export function lineup(over: Partial<LeagueLineupResponse> = {}): LeagueLineupResponse {
  return {
    ok: true, reason: "", week: 9, set_by_hand: false,
    slots: [
      { slot: "QB", player: player("q1", "Quinn Parker", "QB", "B+") },
      { slot: "RB", player: player("r1", "Rory Banks", "RB", "A-") },
      { slot: "RB", player: player("r2", "Ray Dunn", "RB", "C+", "out") },
      { slot: "WR", player: player("w1", "Wes Hill", "WR", "B") },
      { slot: "WR", player: player("w2", "Will Ames", "WR", "B-") },
      { slot: "TE", player: player("t1", "Tom Grant", "TE", "C") },
      { slot: "FLEX", player: null },
    ],
    bench: [player("w3", "Walt Reed", "WR", "C+"), player("r3", "Reid Cole", "RB", "B-")],
    claims: [{ id: "c10", add: player("w9", "Wade Moss", "WR", "B"), drop: player("t2", "Tad Wells", "TE", "D"), start_slot: null }],
    ...over,
  };
}

export function freeAgents(over: Partial<LeagueFreeAgentsResponse> = {}): LeagueFreeAgentsResponse {
  const items = [player("f1", "Finn Ross", "WR", "B+"), player("f2", "Fox Dale", "RB", "B"), player("f3", "Flynn Hart", "TE", "C+")].map((p) => ({ ...p, claim_queued: false }));
  const l = lineup();
  return {
    ok: true, reason: "", week: 9, items, total: 3, page: 1, page_size: 25,
    roster: { size: 16, limit: 16, drop_candidates: [...l.slots.map((s) => s.player).filter((p): p is LeaguePlayer => !!p), ...l.bench].map((p) => ({ ...p, starting: false, being_dropped: false })) },
    ...over,
  };
}

// ----------------------------------------------------------------------------------------------------- ranks (made up)

export function rankInfo(points: number, over: Partial<RankInfo> = {}): RankInfo {
  const idx = Math.min(14, Math.floor(points / 100));
  const metals = ["Bronze", "Silver", "Gold", "Platinum", "Diamond"] as const;
  const steps = ["III", "II", "I"] as const;
  const floor = idx * 100;
  const top = idx === 14;
  return {
    metal: metals[Math.floor(idx / 3)], step: steps[idx % 3], label: `${metals[Math.floor(idx / 3)]} ${steps[idx % 3]}`, points, step_floor: floor,
    step_ceiling: top ? null : floor + 100, to_next: top ? null : floor + 100 - points, next_label: top ? null : `${metals[Math.floor((idx + 1) / 3)]} ${steps[(idx + 1) % 3]}`, top_step: top, ...over,
  };
}

export function resultView(over: Partial<LeagueResultView> = {}): LeagueResultView {
  return {
    grade: {
      letter: "A-",
      rows: [
        { key: "record", label: "Record", letter: "A", text: "Finished 11-3, 1st of 12 in the regular season." },
        { key: "playoffs", label: "Playoffs", letter: "B+", text: "Lost in the final." },
        { key: "draft", label: "Draft", letter: "A", text: "The draft ranked 1st of 12 teams." },
      ],
    },
    points: { record: 12, playoffs: 8, draft: 4, total: 24, autopilot: false, reason: "" },
    rank: { before: rankInfo(338), after: rankInfo(362), points_change: 24, moved: "same" },
    finish: "runner_up", record: { wins: 11, losses: 3, ties: 0 }, ...over,
  };
}

export function myRank(over: Partial<MyRankResponse> = {}): MyRankResponse {
  return {
    ok: true, reason: "", ladder: [], season: null, public_id: "pub-me", has_rank: true, rank: rankInfo(362), points: 362, peak: { ...rankInfo(362), date: "2026-12-07" },
    leagues_finished: 3, titles: 0, place: { season: 214, all_time: 300 }, last_result: resultView(), ...over,
  };
}

const BOARD_TEAMS = ["Ironbark Ferrets", "Northgate Wolves", "Mossy Creek Herons", "Vale Street Comets", "Harbor Foxes"];
export function boardEntry(place: number, over: Partial<BoardEntry> = {}): BoardEntry {
  const name = BOARD_TEAMS[(place - 1) % BOARD_TEAMS.length] + (place > BOARD_TEAMS.length ? ` ${place}` : "");
  return { place, public_id: `pub-${place}`, team_name: name, name_hidden: false, rank: rankInfo(2200 - place * 50), points: 2200 - place * 50, titles: 0, is_you: false, ...over };
}

export function board(over: Partial<LeaderboardResponse> = {}): LeaderboardResponse {
  return {
    ok: true, reason: "", scope: "season", season: { number: 1, starts_on: "2027-01-04", ends_on: "2027-01-25", closed: false, leagues_in_season: 3, leagues_counted: 0 },
    page: 1, page_size: 25, pages: 1, total: 5, ranked_people: 5, entries: [1, 2, 3, 4, 5].map((n) => boardEntry(n)), you: null, ...over,
  };
}

export function profile(over: Partial<PublicProfile> = {}): ProfileResponse {
  return {
    ok: true, reason: "",
    profile: {
      public_id: "pub-1", team_name: "Lakeside Lumberjacks", name_hidden: false, is_you: false, member_since: "2026-11", leagues_finished: 9, titles: 1,
      best_finish: { result: "champion", label: "Champion" }, best_grade: "A", rank: rankInfo(362), peak_rank: rankInfo(410),
      badges: [
        { kind: "champion", label: "Champion", date: "2026-12-07", league: "Ranked Dec 7" },
        { kind: "best_draft", label: "Best draft", date: "2026-11-09", league: "Ranked Nov 9" },
        { kind: "top_rank", label: "Top rank: Silver II", rank: "Silver II", date: "2026-12-07", league: "Ranked Dec 7" },
        { kind: "first_league", label: "First league", date: "2026-11-09", league: "Ranked Nov 9" },
        { kind: "season_end", label: "Season 1 finish: Silver II", rank: "Silver II", season: 1, date: "2026-12-21", league: "Ranked Dec 21" },
      ],
      report: { already_reported: false }, ...over,
    },
  };
}
