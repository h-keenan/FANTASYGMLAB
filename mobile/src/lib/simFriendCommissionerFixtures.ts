// Twin file: web-next/src/lib/simFriendCommissionerFixtures.ts and mobile/src/lib/simFriendCommissionerFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Made-up server answers for the commissioner pages (the same shapes as docs/fantasy-sim-api.md, "Commissioner tools for friend leagues").
// The tests build every state from these, and a picture of each state can be taken by rendering a page with them: the commissioner's view
// (normal, paused, spent pause budget, an open seat), a member's view of a paused league, a lobby before the start with its rules, and a
// started lobby with open teams. No real people, teams or league ids.
import type { CommissionerPause, CommissionerSeat, CommissionerTools, FriendCommissioner } from "./simFriendCommissioner.ts";
import { FRIEND_EXTRAS, LEAGUE_HOME_PLAYING, LOBBY_AS_HOST, LOBBY_AS_MEMBER } from "./simFriendFixtures.ts";
import type { FriendLeagueExtras } from "./simFriendLeague.ts";
import type { LobbyRules } from "./simFriendRules.ts";
import type { LeagueDayResponse } from "./simLeagues.ts";
import type { SimLobby } from "./simLobby.ts";

export const COMMISSIONER_NEXT_DUE = "2027-01-12T02:00:00Z";
export const COMMISSIONER_RESUMES_BY = "2027-01-19T02:00:00Z";

const ok = { available: true, reason: "", message: "" } as const;
const no = (reason: string, message: string) => ({ available: false, reason, message });

/** Four teams: you (the commissioner), a person, an AI GM and one more AI GM. */
export const COMMISSIONER_SEATS: CommissionerSeat[] = [
  { team_id: "t1", team_name: "Sunday Crew", state: "person", is_you: true, is_host: true, ai_running: false },
  { team_id: "t2", team_name: "Blitz Bros", state: "person", is_you: false, is_host: false, ai_running: false },
  { team_id: "t3", team_name: "Hail Mary FC", state: "person", is_you: false, is_host: false, ai_running: false },
  { team_id: "t4", team_name: "Waiver Wolves", state: "ai", is_you: false, is_host: false, ai_running: true },
];

export const COMMISSIONER_TOOLS: CommissionerTools = {
  rename: { ...ok, current: "Sunday Scaries", max_length: 30 },
  week_length: { ...ok, current: 48, choices: [{ hours: 24, label: "Fast" }, { hours: 48, label: "Standard" }, { hours: 72, label: "Slow" }] },
  game_time: { ...ok, current: "02:00", unit: "UTC", choices: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`) },
  extend: { ...ok, choices: [24, 48], extended_hours: 0 },
  pause: { ...ok, days_left: 14, longest_days: 7 },
  resume: no("not_paused", "The league is not paused."),
  remove_member: { ...ok, teams: ["t2", "t3"] },
  hand_to_ai: { ...ok, teams: ["t2", "t3"] },
  open_seat: { ...ok, teams: ["t4"] },
  close_seat: no("seat_not_found", "There is no one on that team."),
  invite_back: no("seat_not_found", "There is no one on that team."),
  transfer: { ...ok, teams: ["t2", "t3"] },
};

const PAUSE_RUNNING: CommissionerPause = { paused: false, since: null, resumes_by: null, max_hours: 168, budget_hours: 336, days_left: 14, remaining_seconds: null };

export const COMMISSIONER_LOCKED = {
  scoring_and_lineup: { locked: true, reason: "locked_at_draft", message: "Scoring and lineup settings were fixed at the draft and never change." },
  playoff_teams: { locked: true, reason: "locked_at_draft", message: "The playoff field was fixed at the draft. The schedule and bracket are built from it." },
  draft_order: { locked: true, reason: "locked_at_draft", message: "The draft has been played." },
};

export const COMMISSIONER_NOT_AVAILABLE_BLOCKS = {
  trades: no("not_available", "Trades between people are not open yet, so there is no trade deadline or trade approval to set."),
  waivers: no("not_available", "Every shared league settles claims worst record first. That is the only waiver mode, so there is nothing to choose."),
};

export const COMMISSIONER_NORMAL: FriendCommissioner = {
  is_commissioner: true,
  available: true,
  seats: COMMISSIONER_SEATS,
  clock: { week_hours: 48, week_label: "Standard", game_time_utc: "02:00", next_due_at: COMMISSIONER_NEXT_DUE, extended_hours: 0 },
  pause: PAUSE_RUNNING,
  tools: COMMISSIONER_TOOLS,
  locked: COMMISSIONER_LOCKED,
  not_available: COMMISSIONER_NOT_AVAILABLE_BLOCKS,
};

/** Paused for a day: no game time, a resume tool, every clock tool says why it waits. */
export const COMMISSIONER_PAUSED: FriendCommissioner = {
  ...COMMISSIONER_NORMAL,
  clock: { ...COMMISSIONER_NORMAL.clock, next_due_at: null },
  pause: { paused: true, since: "2027-01-12T20:00:00Z", resumes_by: COMMISSIONER_RESUMES_BY, max_hours: 168, budget_hours: 336, days_left: 13, remaining_seconds: 21_600 },
  tools: {
    ...COMMISSIONER_TOOLS,
    week_length: { ...COMMISSIONER_TOOLS.week_length, ...no("paused", "The league is paused. Resume it first.") },
    game_time: { ...COMMISSIONER_TOOLS.game_time, ...no("paused", "The league is paused. Resume it first.") },
    extend: { ...COMMISSIONER_TOOLS.extend, ...no("paused", "The league is paused. Resume it first.") },
    pause: { ...COMMISSIONER_TOOLS.pause, ...no("paused", "The league is paused. Resume it first.") },
    resume: ok,
  },
};

/** The season's 14 pause days are used up. */
export const COMMISSIONER_PAUSE_SPENT: FriendCommissioner = {
  ...COMMISSIONER_NORMAL,
  pause: { ...PAUSE_RUNNING, days_left: 0 },
  tools: { ...COMMISSIONER_TOOLS, pause: { ...COMMISSIONER_TOOLS.pause, ...no("limit_reached", "This league has used all of its pause time for the season."), days_left: 0 } },
};

/** One team is open for a new manager, and one was removed and can be invited back. */
export const COMMISSIONER_OPEN_SEAT: FriendCommissioner = {
  ...COMMISSIONER_NORMAL,
  seats: [
    COMMISSIONER_SEATS[0],
    COMMISSIONER_SEATS[1],
    { team_id: "t3", team_name: "Hail Mary FC", state: "ai", is_you: false, is_host: false, ai_running: true },
    { team_id: "t4", team_name: "Waiver Wolves", state: "open", is_you: false, is_host: false, ai_running: true },
  ],
  tools: {
    ...COMMISSIONER_TOOLS,
    remove_member: { ...ok, teams: ["t2"] },
    hand_to_ai: { ...ok, teams: ["t2"] },
    open_seat: { ...ok, teams: [] , ...no("seat_not_found", "There is no one on that team.") },
    close_seat: { ...ok, teams: ["t4"] },
    invite_back: { ...ok, teams: ["t3"] },
    transfer: { ...ok, teams: ["t2"] },
  },
};

/** What a member sees of a paused league: seats, clock and pause, no tools. */
export const COMMISSIONER_MEMBER_PAUSED: FriendCommissioner = {
  ...COMMISSIONER_PAUSED,
  is_commissioner: false,
  seats: COMMISSIONER_SEATS.map((s) => ({ ...s, is_you: s.team_id === "t2" })),
  tools: null,
};

function home(commissioner: FriendCommissioner, paused: boolean): LeagueDayResponse & { friend: FriendLeagueExtras } {
  return {
    ...LEAGUE_HOME_PLAYING,
    friend: { ...FRIEND_EXTRAS, is_host: commissioner.is_commissioner, commissioner },
    league: { ...LEAGUE_HOME_PLAYING.league, paused, next_due_at: paused ? null : LEAGUE_HOME_PLAYING.league.next_due_at, commands_close_at: paused ? null : LEAGUE_HOME_PLAYING.league.commands_close_at },
  };
}

export const HOME_COMMISSIONER_NORMAL = home(COMMISSIONER_NORMAL, false);
export const HOME_COMMISSIONER_PAUSED = home(COMMISSIONER_PAUSED, true);
export const HOME_COMMISSIONER_PAUSE_SPENT = home(COMMISSIONER_PAUSE_SPENT, false);
export const HOME_COMMISSIONER_OPEN_SEAT = home(COMMISSIONER_OPEN_SEAT, false);
export const HOME_MEMBER_PAUSED = home(COMMISSIONER_MEMBER_PAUSED, true);
/** A member of a league whose commissioner tools are not on (the server flag is off): no `commissioner` block at all. */
export const HOME_NO_COMMISSIONER_BLOCK: LeagueDayResponse & { friend: FriendLeagueExtras } = { ...LEAGUE_HOME_PLAYING, friend: { ...FRIEND_EXTRAS } };

// ------------------------------------------------------------------------------------------------------------- the lobby

export const LOBBY_RULES: LobbyRules = {
  playoff_teams: { current: 6, text: "6 teams", editable: true, choices: [{ id: 4, text: "4 teams" }, { id: 6, text: "6 teams" }, { id: 8, text: "8 teams" }] },
  draft_order: { current: "lot", text: "Drawn by lot when the league starts", order: [], editable: true, choices: [{ id: "lot", text: "Drawn by lot when the league starts" }, { id: "set", text: "Set by the commissioner" }] },
  locked: false,
};

const REFS = ["ref-aaaa1", "ref-bbbb2", "ref-cccc3"];

function withRefs(l: SimLobby): SimLobby {
  return { ...l, members: l.members.map((m, i) => ({ ...m, ref: REFS[i] })) };
}

/** Before the start, as the commissioner: rules ride on the lobby and every member has a `ref`. */
export const LOBBY_RULES_AS_HOST: SimLobby = { ...withRefs(LOBBY_AS_HOST), rules: LOBBY_RULES };

/** The same lobby, as a member: both rules are read-only. */
export const LOBBY_RULES_AS_MEMBER: SimLobby = {
  ...withRefs(LOBBY_AS_MEMBER),
  rules: {
    playoff_teams: { ...LOBBY_RULES.playoff_teams, editable: false },
    draft_order: { ...LOBBY_RULES.draft_order, current: "set", text: "Set by the commissioner", order: [REFS[1], REFS[0], REFS[2]], editable: false },
    locked: false,
  },
};

/** A started league with two open teams, read by somebody with the code who is not in it. */
export const LOBBY_STARTED_OPEN_SEATS: SimLobby = {
  ...LOBBY_AS_MEMBER,
  started: true,
  is_member: false,
  can_start: false,
  seats_filled: 2,
  seats_open: 2,
  league_id: null,
  league_status: "playing",
  changes: [],
  members: LOBBY_AS_MEMBER.members.slice(0, 2).map((m) => ({ ...m, is_you: false })),
  open_seats: [{ team_id: "t3", team_name: "Hail Mary FC" }, { team_id: "t4", team_name: "Waiver Wolves" }],
  removed: false,
};

export const LOBBY_STARTED_ONE_OPEN_SEAT: SimLobby = { ...LOBBY_STARTED_OPEN_SEATS, seats_open: 1, open_seats: [{ team_id: "t4", team_name: "Waiver Wolves" }] };
export const LOBBY_STARTED_NO_OPEN_SEATS: SimLobby = { ...LOBBY_STARTED_OPEN_SEATS, seats_open: 0, open_seats: [] };
// The server marks a removed person as `left` too (every person who is out of the league is), so a lobby that says `removed` says `left`.
export const LOBBY_STARTED_REMOVED: SimLobby = { ...LOBBY_STARTED_NO_OPEN_SEATS, removed: true, left: true };
