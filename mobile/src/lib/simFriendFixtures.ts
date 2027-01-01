// Twin file: web-next/src/lib/simFriendFixtures.ts and mobile/src/lib/simFriendFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Made-up server answers for Fantasy Sim friend leagues (the same shapes as docs/fantasy-sim-api.md, "Friends leagues on the shared
// engine"). The tests build every screen state from these, and pictures of each state can be taken by rendering a page with them:
// options, a lobby before the start as host, member and visitor, the draft running, and a playing friend league home. No real people.
import type { FriendChange, FriendLeagueExtras, FriendOptions, FriendSettingsView } from "./simFriendLeague.ts";
import type { LeagueDayResponse, LeagueLobbyResponse } from "./simLeagues.ts";
import type { SimLobby, SimLobbyOptions } from "./simLobby.ts";

const yes = (text: string) => ({ id: true, text });
const no = (text: string) => ({ id: false, text });

export const FRIEND_OPTIONS: FriendOptions = {
  fields: [
    { key: "scoring", label: "Scoring", default: "ppr", choices: [{ id: "ppr", text: "PPR (a point per catch)" }, { id: "half", text: "Half PPR (half a point per catch)" }, { id: "std", text: "Standard (no points for catches)" }] },
    { key: "te_premium", label: "Tight end bonus", default: 0, choices: [{ id: 0, text: "None" }, { id: 0.5, text: "+0.5 per tight end catch" }, { id: 1, text: "+1 per tight end catch" }] },
    { key: "superflex", label: "Superflex", default: false, choices: [no("Off: one starting quarterback"), yes("On: one starting spot can be a second quarterback")] },
    { key: "wr_slots", label: "Wide receivers", default: 2, choices: [{ id: 2, text: "2 starting wide receivers" }, { id: 3, text: "3 starting wide receivers" }] },
    { key: "flex_type", label: "Flex spot", default: "flex", choices: [{ id: "flex", text: "Running back, wide receiver or tight end" }, { id: "rb_wr", text: "Running back or wide receiver only" }] },
    { key: "include_k", label: "Kicker", default: true, choices: [yes("Each team starts a kicker"), no("No kickers")] },
    { key: "include_def", label: "Team defense", default: false, choices: [yes("Each team starts a team defense"), no("No team defenses")] },
    { key: "tiebreaker", label: "Tiebreaker", default: "points_for", choices: [{ id: "points_for", text: "Most points scored" }, { id: "head_to_head", text: "Head to head record first" }] },
    { key: "bench", label: "Bench", default: 6, min: 4, max: 10 },
    { key: "difficulty", label: "AI managers", default: "normal", choices: [{ id: "easy", text: "Easy" }, { id: "normal", text: "Normal" }, { id: "hard", text: "Hard" }] },
  ],
  team_counts: [8, 10, 12, 14],
  week_hours: [{ hours: 24, label: "Fast" }, { hours: 48, label: "Standard" }, { hours: 72, label: "Slow" }],
  defaults: { scoring: "ppr", te_premium: 0, superflex: false, wr_slots: 2, flex_type: "flex", include_k: true, include_def: false, tiebreaker: "points_for", bench: 6, difficulty: "normal" },
  not_available: [
    { key: "draft_and_watch", label: "Draft & Watch", reason: "Draft & Watch plays your team for you, so it cannot run in a league with other people." },
    { key: "dynasty", label: "Dynasty and multi-season leagues", reason: "Shared leagues are one season of redraft for now. Dynasty is a solo mode." },
  ],
};

/** GET /lobbies/options with the server flag on. Take `friend_settings` away to see today's pages. */
export const FRIEND_LOBBY_OPTIONS: SimLobbyOptions = {
  ok: true, reason: "", is_premium: true, free_season_used: false, can_create: true, upsell: null, default_week_hours: 48, default_teams: 12,
  team_counts: [8, 10, 12, 14], name_max: 30, team_name_max: 40,
  week_hours: [{ hours: 24, label: "Fast", season_days: 17 }, { hours: 48, label: "Standard", season_days: 34 }, { hours: 72, label: "Slow", season_days: 51 }],
  friend_settings: FRIEND_OPTIONS,
};

export const FRIEND_SETTINGS_VIEW: FriendSettingsView = {
  headline: "12 teams, 48-hour weeks, PPR",
  editable: true,
  current: { teams: 12, week_hours: 48, scoring: "ppr", te_premium: 0, superflex: false, wr_slots: 2, flex_type: "flex", include_k: true, include_def: false, tiebreaker: "points_for", bench: 6, difficulty: "normal" },
  items: [
    { key: "teams", label: "Teams", text: "12 teams" },
    { key: "week_hours", label: "Week length", text: "48 hours (Standard)" },
    { key: "scoring", label: "Scoring", text: "PPR (a point per catch)" },
    { key: "bench", label: "Bench", text: "6 bench spots" },
  ],
};

export const FRIEND_CHANGES: FriendChange[] = [
  { seq: 1, at: "2027-01-04T15:00:00Z", kind: "settings_changed", by: "Sunday Crew", by_you: false, summary: "The commissioner changed Scoring from PPR (a point per catch) to Half PPR (half a point per catch).",
    changes: [{ field: "scoring", label: "Scoring", from_text: "PPR (a point per catch)", to_text: "Half PPR (half a point per catch)" }] },
  { seq: 2, at: "2027-01-05T01:30:00Z", kind: "settings_changed", by: "Sunday Crew", by_you: false, summary: "The commissioner changed Bench from 6 bench spots to 8 bench spots." },
];

const BASE: SimLobby = {
  code: "K7QX2M", name: "Sunday Scaries", visibility: "invite", week_hours: 48, week_label: "Standard", season_days: 34, season_weeks: 17, teams: 12,
  seats_filled: 3, seats_open: 9, is_host: true, is_member: true, started: false, ai_seats: 9, can_start: true, game_id: null,
  members: [{ team_name: "Sunday Crew", is_host: true, is_you: true }, { team_name: "Blitz Bros", is_host: false, is_you: false }, { team_name: "Hail Mary FC", is_host: false, is_you: false }],
  settings: FRIEND_SETTINGS_VIEW, shared: true, league_id: null, changes: FRIEND_CHANGES,
};

/** Before the start, as the host (Start league is the one main button, Edit settings sits in the settings card). */
export const LOBBY_AS_HOST: SimLobby = { ...BASE };

export const LOBBY_AS_MEMBER: SimLobby = {
  ...BASE, is_host: false, can_start: false,
  members: [{ team_name: "Sunday Crew", is_host: true, is_you: false }, { team_name: "Blitz Bros", is_host: false, is_you: true }, { team_name: "Hail Mary FC", is_host: false, is_you: false }],
  settings: { ...FRIEND_SETTINGS_VIEW, editable: false },
};

/** Someone with the code who has not joined: they read the settings, never the change list. */
export const LOBBY_AS_VISITOR: SimLobby = { ...LOBBY_AS_MEMBER, is_member: false, changes: [], members: LOBBY_AS_MEMBER.members.map((m) => ({ ...m, is_you: false })) };

/** The host started the league; the timer is drafting. */
export const LOBBY_DRAFTING: SimLobby = {
  ...BASE, started: true, can_start: false, seats_open: 0, league_id: "5b7e1c2e-aaaa-4d3a-8a52-0c9b4f1d7e01", league_status: "drafting", settings: { ...FRIEND_SETTINGS_VIEW, editable: false },
};

export const LOBBY_PLAYING: SimLobby = { ...LOBBY_DRAFTING, league_status: "playing" };

/** A lobby started the old way (each member has their own copy): opens through `enter`, exactly as before. */
export const LOBBY_OWN_COPY: SimLobby = { ...BASE, started: true, shared: false, can_start: false, league_id: null, game_id: null };

export const FRIEND_EXTRAS: FriendLeagueExtras = { kind: "friends", is_host: true, host_team: "Sunday Crew", settings: { ...FRIEND_SETTINGS_VIEW, editable: false }, changes: FRIEND_CHANGES };

const LEAGUE_ID = "5b7e1c2e-aaaa-4d3a-8a52-0c9b4f1d7e01";

/** GET /leagues/{id} while the draft runs: a lobby answer plus `friend`. */
export const LEAGUE_HOME_DRAFTING: LeagueLobbyResponse & { friend: FriendLeagueExtras } = {
  ok: true, reason: "", friend: FRIEND_EXTRAS,
  league: {
    id: LEAGUE_ID, name: "Sunday Scaries", ranked: false, status: "open", teams: 12, season_days: 17, cadence_hours: 48, people: 3, ai_seats: 9, seats_open: 9,
    opens_at: null, starts_at: "2027-01-05T02:00:00Z", game_time_utc: "02:00", is_member: true, team_name: "Sunday Crew", name_hidden: false, day: 0, next_due_at: null,
    kind: "friends", week_label: "Standard",
  },
  lobby: {
    people: 3, ai_seats: 9,
    seats: [
      { seat: 1, kind: "person", name: "Sunday Crew", is_you: true, name_hidden: false },
      { seat: 2, kind: "person", name: "Blitz Bros", is_you: false, name_hidden: false },
      { seat: 3, kind: "person", name: "Hail Mary FC", is_you: false, name_hidden: false },
      { seat: 4, kind: "ai", name: null, is_you: false, name_hidden: false },
    ],
  },
};

/** GET /leagues/{id} for a playing friend league (week 3 of 17, 48-hour weeks). */
export const LEAGUE_HOME_PLAYING: LeagueDayResponse & { friend: FriendLeagueExtras } = {
  ok: true, reason: "", friend: FRIEND_EXTRAS,
  league: {
    id: LEAGUE_ID, name: "Sunday Scaries", status: "playing", ranked: false, season_days: 17, day: 3, week: 3, phase: "regular", playoff_teams: 6, game_time_utc: "02:00",
    next_due_at: "2027-01-12T02:00:00Z", commands_close_at: "2027-01-12T01:55:00Z", champion: null, champion_team_id: null,
    kind: "friends", cadence_hours: 48, week_label: "Standard",
  },
  you: { team_id: "t1", team_name: "Sunday Crew", name_hidden: false, mode: "human", roster_size: 16, record: { rank: 2, team_id: "t1", name: "Sunday Crew", wins: 2, losses: 0, ties: 0, pf: 241.4, pa: 198.2, streak: "W2", playoff_seed: 2, playoff_status: null, is_you: true, is_person: true } },
  tonight: { kind: "game", opponent: { team_id: "t2", name: "Blitz Bros", is_person: true }, home: true },
  last_result: { week: 2, kind: "regular", you: { opponent: "Hail Mary FC", your_pts: 118.6, opp_pts: 101.2, result: "win" } },
  standings: [
    { rank: 1, team_id: "t2", name: "Blitz Bros", wins: 2, losses: 0, ties: 0, pf: 250.1, pa: 190.4, streak: "W2", playoff_seed: 1, playoff_status: null, is_you: false, is_person: true },
    { rank: 2, team_id: "t1", name: "Sunday Crew", wins: 2, losses: 0, ties: 0, pf: 241.4, pa: 198.2, streak: "W2", playoff_seed: 2, playoff_status: null, is_you: true, is_person: true },
    { rank: 3, team_id: "t3", name: "Hail Mary FC", wins: 1, losses: 1, ties: 0, pf: 220.9, pa: 224.0, streak: "L1", playoff_seed: 3, playoff_status: null, is_you: false, is_person: true },
    { rank: 4, team_id: "t4", name: "Waiver Wolves", wins: 0, losses: 2, ties: 0, pf: 180.2, pa: 230.5, streak: "L2", playoff_seed: null, playoff_status: null, is_you: false, is_person: false },
  ],
};
