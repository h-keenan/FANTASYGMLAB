// Twin file: web-next/src/lib/simFriendLeague.ts and mobile/src/lib/simFriendLeague.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend leagues on the shared engine: the response types, the words and the small rules the lobby and league pages
// share. Pure, no React. Backend: modules/sim/friend_league.py and friend_settings.py (docs/fantasy-sim-api.md, "Friends leagues on the
// shared engine"). With the server flag off none of this appears: `friend_settings` is missing from the options and a lobby view has
// no `settings`, so every page falls back to the lobby it always showed.
import { awayTakenText, LEAGUE_AI_RUNNING, localDayTimeText, ordinal, type LeagueAway, type LeagueDayInfo, type LeagueTonight, type LeagueLastResult } from "./simLeagues.ts";
import { gameTimeLocalText, localizeUtcTimes, type FriendCommissioner } from "./simFriendCommissioner.ts";
import type { LeagueRules, LobbyOpenSeat, LobbyRules, LobbyRulesBody } from "./simFriendRules.ts";
import type { SimLobby } from "./simLobby.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type FriendValue = string | number | boolean;

export interface FriendChoice {
  id: FriendValue;
  text: string;
}

/** One league setting the server offers: choices, or a whole-number range. */
export interface FriendField {
  key: string;
  label: string;
  choices?: FriendChoice[];
  min?: number;
  max?: number;
  default: FriendValue;
}

export interface FriendNotAvailable {
  key: string;
  label: string;
  reason: string;
}

export interface FriendOptions {
  fields: FriendField[];
  team_counts: number[];
  week_hours: { hours: number; label: string }[];
  defaults: Record<string, FriendValue>;
  not_available: FriendNotAvailable[];
}

export interface FriendSettingsView {
  items: { key: string; label: string; text: string }[];
  headline: string;
  /** The settings plus `teams` and `week_hours`. */
  current: Record<string, FriendValue>;
  editable: boolean;
}

export interface FriendChange {
  seq: number;
  /** ISO time the change was made. */
  at: string;
  kind: string;
  by: string | null;
  by_you: boolean;
  summary: string;
  changes?: { field: string; label: string; from_text: string; to_text: string }[];
}

export type FriendLeagueStatus = "starting" | "drafting" | "playing" | "complete";

/** What a lobby view carries once the server's friend flag is on (all optional: off means none of it). */
export interface FriendLobbyExtras {
  settings?: FriendSettingsView;
  shared?: boolean;
  league_id?: string | null;
  /** Set for somebody who left or was removed from a league that has ended: the league whose season review they can still read. */
  result_league_id?: string | null;
  league_status?: FriendLeagueStatus;
  /** Only when the commissioner picked a game time in the lobby: the UTC time of day, and (automatic draft) when the first game will run. */
  game_time_utc?: string;
  first_game_at?: string;
  changes?: FriendChange[];
  season_weeks?: number;
  left?: boolean;
  /** Playoff teams and draft order (fixed at the draft). */
  rules?: LobbyRules;
  /** A started league's open teams, for somebody with the code. */
  open_seats?: LobbyOpenSeat[];
  removed?: boolean;
}

/** What GET /leagues/{id} adds for a friend league. */
export interface FriendLeagueExtras {
  kind: "friends";
  is_host: boolean;
  host_team: string | null;
  settings: FriendSettingsView;
  changes: FriendChange[];
  /** Playoff teams and draft order, fixed at the draft. */
  rules?: LeagueRules;
  /** Seats, clock and pause for every member; the tools only for the commissioner. Missing with the server flag off. */
  commissioner?: FriendCommissioner;
}

export interface FriendPoolPlayer {
  id: string;
  headshot_id?: string | null;
  name: string;
  pos: string;
  team: string;
  age?: number | null;
  projection: number;
  adp?: number | null;
  bye_week?: number | null;
}

export interface FriendPoolResponse {
  ok: boolean;
  reason: string;
  players: FriendPoolPlayer[];
  total: number;
  page: number;
  page_size: number;
}

export interface FriendQueueResponse {
  ok: boolean;
  reason: string;
  pids?: string[];
  locked?: boolean;
  queued?: number;
}

export interface FriendSettingsEditBody extends LobbyRulesBody {
  settings?: Record<string, FriendValue>;
  teams?: number;
  week_hours?: number;
}

export interface FriendEditResponse {
  ok: boolean;
  reason: string;
  message?: string;
  fields?: string[];
  changed?: { field: string; label: string; from_text: string; to_text: string }[];
  lobby?: SimLobby;
}

export type FriendLobbyLike = Pick<SimLobby, "started"> & FriendLobbyExtras;

// ------------------------------------------------------------------------------------------------------------ state

export function friendOptionsOn(options: { friend_settings?: FriendOptions } | null | undefined): options is { friend_settings: FriendOptions } {
  return Boolean(options?.friend_settings && Array.isArray(options.friend_settings.fields));
}

export function lobbyIsFriend(lobby: FriendLobbyLike | null | undefined): boolean {
  return Boolean(lobby?.settings);
}

export type FriendStage = "own_copy" | "before" | "drafting" | "open" | "left";

/**
 * Where a lobby is. Not a friend lobby, or one started the old way (own copies): `own_copy`, which the pages treat as today. A shared
 * lobby is `before` the start, `drafting` until the league is playing, then `open` (the league's own pages), or `left` for a person
 * who handed their seat to an AI GM.
 */
export function friendStage(lobby: FriendLobbyLike): FriendStage {
  if (!lobby.settings) return "own_copy";
  if (!lobby.started) return "before";
  if (lobby.shared === false) return "own_copy";
  if (lobby.left && !lobby.removed) return "left"; // somebody the commissioner removed is told that (the seats view), not "you left"
  if (lobby.league_status === "playing" || lobby.league_status === "complete") return lobby.league_id ? "open" : "drafting";
  return "drafting";
}

/** How often the page asks again while the draft runs, and while people are still joining. */
export const FRIEND_DRAFT_POLL_MS = 10_000;

export function friendLeaguePath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}`;
}

/** Where a lobby row goes: a started shared league you are in opens the league, anything else opens the lobby. */
export function lobbyOpenTarget(lobby: { code: string } & FriendLobbyExtras & { started: boolean }): { kind: "league"; id: string } | { kind: "lobby"; code: string } {
  if (lobby.started && lobby.shared !== false && lobby.league_id && (lobby.league_status === "playing" || lobby.league_status === "complete")) {
    return { kind: "league", id: lobby.league_id };
  }
  return { kind: "lobby", code: lobby.code };
}

/** The lobby code of the league you are in, found from your own lobby list (the league answer carries no code). */
export function lobbyCodeForLeague(lobbies: ({ code: string } & FriendLobbyExtras)[] | undefined, leagueId: string): string | null {
  return lobbies?.find((l) => l.league_id === leagueId)?.code ?? null;
}

// ------------------------------------------------------------------------------------------------------------ words

export const FRIEND_SETTINGS_TITLE = "League settings";
export const FRIEND_SETTINGS_EDIT = "Edit settings";
export const FRIEND_SETTINGS_SAVE = "Save settings";
export const FRIEND_SETTINGS_CANCEL = "Cancel";
export const FRIEND_SETTINGS_HIDE = "Hide settings";
export const FRIEND_SETTINGS_SHOW = "Change settings";
export const FRIEND_CHANGES_TITLE = "Changes";
export const FRIEND_CHANGES_EMPTY = "No changes yet.";
export const FRIEND_DRAFT_LIST_TITLE = "Players you want";
export const FRIEND_DRAFT_LIST_OPEN = "Choose players";
export const FRIEND_DRAFT_RULE = "The computer is drafting every team. It goes for each person's list first.";
export const FRIEND_DRAFT_LIST_NOTE = "The computer goes for these first, in order. When your list runs out, it picks the best player left for you.";
export const FRIEND_DRAFT_LIST_NOTE_LIVE = "Your queue for the draft room. If you miss a pick or are not there, the computer goes for these first, in order. You can change it in the room too.";
export const FRIEND_DRAFTING_BODY_LIVE = "Your league drafts in a room, one pick at a time. Open it to see the clock and make your picks.";
export const FRIEND_DRAFTING_ROOM = "Open the draft room";
export const FRIEND_DRAFT_LIST_EMPTY = "Your list is empty.";
export const FRIEND_DRAFT_LIST_FULL = "Your draft list is full. Remove a player to add another.";
export const FRIEND_DRAFT_SAVED = "Saved";
export const FRIEND_DRAFT_SAVING = "Saving";
export const FRIEND_DRAFT_FAILED = "Could not save your list.";
export const FRIEND_DRAFT_LOCKED = "The league has started, so the draft list is locked.";
export const FRIEND_POOL_ERROR = "Could not load players. Try again.";
export const FRIEND_DRAFTING_TITLE = "The draft is running";
export const FRIEND_DRAFTING_BODY = "Your league is drafting. This page updates by itself and opens your league when the draft is done.";
export const FRIEND_OPENING = "Opening your league";
export const FRIEND_LEFT_TITLE = "You left this league";
export const FRIEND_LEFT_BODY = "An AI GM runs your old team now.";
/** The same screen once the season is over: nobody runs the old team any more. */
export const FRIEND_LEFT_BODY_ENDED = "The season is over.";
/** Somebody who left or was removed reads their old team's season once it has ended (read only). */
export const FRIEND_LEFT_BODY_READ = "The season is over. You can still read how it went for your team.";
export const FRIEND_LEFT_READ_ACTION = "Your season in review";
/** Before the start, every person changes their own team name, and the commissioner has the running league's tools page. */
export const FRIEND_TEAM_NAME_LABEL = "Your team name";
export const FRIEND_TEAM_NAME_SAVE = "Save team name";
export const LOBBY_COMMISSIONER_NOTE = "Rename the league, manage people or make a new code";
/** The question before a commissioner deletes a lobby: with people in it, it says what they lose. */
export function lobbyDeletePrompt(others: number): string {
  if (others <= 0) return "Delete this league for everyone? This can't be undone.";
  return `Delete this league? ${others} ${others === 1 ? "person is" : "people are"} in it and will lose their place. This can't be undone.`;
}
export const FRIEND_LEAVE_LABEL = "Leave league";
export const FRIEND_LEAVE_PROMPT = "Leave this league? An AI GM takes over your team and you cannot take it back.";
export const FRIEND_LEAVE_ERROR = "Could not leave the league. Try again.";
export const FRIEND_CREATE_NOTE = "Your lobby starts with these settings. The commissioner can change them until the league starts.";
export const FRIEND_WEEK_NOTE = (hours: number) => `Each week takes ${hours} hours.`;
export const FRIEND_KIND_TAG = "Friends";
export const FRIEND_LIST_DRAFTING = "Drafting";
export const FRIEND_HOST_YOU = "You are the commissioner";
export const FRIEND_COMMISSIONER = "Commissioner";
export const FRIEND_NOT_RANKED = "A friend league never changes your rank.";
export const FRIEND_UNAVAILABLE = "Friends leagues are not available right now. Try again later.";
export const FRIEND_BACK_LABEL = "My leagues";

const REASON_TEXT: Record<string, string> = {
  friend_leagues_unavailable: FRIEND_UNAVAILABLE,
  sim_storage_unavailable: "Friends leagues are not available yet. Try again later.",
  lobby_full: "That league is full.",
  lobby_started: "This league has already started.",
  not_enough_members: "A league needs at least 2 teams to start. Share the link to get a friend in.",
  league_not_found: "We could not find that league.",
  lobby_not_found: "That code does not match a league. Check it and try again.",
  premium_required: "Creating a league needs Pro. Joining is free.",
  not_host: "Only the commissioner can change the league.",
  busy: "Someone changed the league at the same moment. Look at the new settings and try again.",
  teams_below_members: "More people are in than that many teams. Pick a larger number of teams.",
  setting_not_available: "That setting is not available in a friend league.",
  not_member: "You need a seat in this league first.",
  leave_from_lobby: "Leave from the league lobby.",
};

/** A plain sentence for a friend-league reason. The server's own message wins when it sent one (it knows the numbers). */
export function friendReasonMessage(reason: string, message?: string): string {
  if (message && !/^Request failed/.test(message)) return message;
  return REASON_TEXT[reason] ?? "Something went wrong. Try again.";
}

export function friendIsStale(reason: string): boolean {
  return reason === "busy" || reason === "lobby_started" || reason === "not_host";
}

// ------------------------------------------------------------------------------------------------------ setting controls

export type FriendControl = "toggle" | "choices" | "steps" | "picker";

/**
 * The short word a pill shows for a choice ("Half PPR", not "Half PPR (half a point per catch)"). The server's long text is shown on a
 * line under the pills for the chosen one. A choice with no short word falls back to the server's text, and a row whose words would not
 * fit a 360 point phone is drawn as a list in a sheet instead (`friendControl` says "picker"). The test over
 * tests/fixtures/friend_settings_options.json (a copy of modules/sim/friend_settings.options()) fails when a new choice has no short word.
 */
export const FRIEND_SHORT_LABELS: Record<string, Record<string, string>> = {
  scoring: { ppr: "PPR", half: "Half PPR", std: "Standard" },
  te_premium: { "0": "None", "0.5": "+0.5", "1": "+1" },
  wr_slots: { "2": "2", "3": "3" },
  flex_type: { flex: "RB/WR/TE", rb_wr: "RB/WR" },
  tiebreaker: { points_for: "Points", head_to_head: "Head to head" },
  difficulty: { easy: "Easy", normal: "Normal", hard: "Hard" },
};

/** Most characters in one pill, in all the pills of a row, and most whole-number pills in a row (a 360 point phone, fill row). */
export const FRIEND_PILL_MAX_EACH = 14;
export const FRIEND_PILL_MAX_TOTAL = 30;
export const FRIEND_PILL_MAX_COUNT = 8;

export function friendChoiceShort(field: FriendField, choice: FriendChoice): string {
  return FRIEND_SHORT_LABELS[field.key]?.[String(choice.id)] ?? choice.text;
}

export function friendControl(field: FriendField): FriendControl {
  const c = field.choices;
  if (c && c.length === 2 && c.every((x) => typeof x.id === "boolean")) return "toggle";
  if (!c) return friendFieldOptions(field).length <= FRIEND_PILL_MAX_COUNT ? "steps" : "picker";
  const words = c.map((x) => friendChoiceShort(field, x));
  const fits = words.every((w) => w.length <= FRIEND_PILL_MAX_EACH) && words.join("").length <= FRIEND_PILL_MAX_TOTAL;
  return fits ? "choices" : "picker";
}

/** The pills (or picker rows) of a field: its choices in their short words, or every whole number from `min` to `max`. The key is the value as a string. */
export function friendFieldOptions(field: FriendField): { key: string; label: string }[] {
  if (field.choices) return field.choices.map((c) => ({ key: String(c.id), label: friendChoiceShort(field, c) }));
  const lo = field.min ?? 0;
  const hi = field.max ?? lo;
  return Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => ({ key: String(lo + i), label: String(lo + i) }));
}

/** The line under a field's pills: the chosen choice in the server's own words. Empty when the pill already says it all (a number range, "None", "Normal"). */
export function friendChosenNote(field: FriendField, value: FriendValue | undefined): string {
  const text = field.choices ? friendChoiceText(field, value) : "";
  return friendFieldOptions(field).some((o) => o.key === String(value) && o.label === text) ? "" : text;
}

/** Turns the pill key back into the value the server sent (number, true or false, or text). */
export function friendParseValue(field: FriendField, key: string): FriendValue {
  const hit = field.choices?.find((c) => String(c.id) === key);
  if (hit) return hit.id;
  const n = Number(key);
  return field.choices ? key : Number.isFinite(n) ? n : key;
}

export function friendChoiceText(field: FriendField, value: FriendValue | undefined): string {
  const v = value ?? field.default;
  return field.choices?.find((c) => c.id === v)?.text ?? String(v);
}

/** The starting values for a form: the server's defaults, over which a lobby's current settings are laid. */
export function friendInitialValues(options: FriendOptions, current?: Record<string, FriendValue> | null): Record<string, FriendValue> {
  const out: Record<string, FriendValue> = {};
  for (const f of options.fields) out[f.key] = current && f.key in current ? current[f.key] : (options.defaults[f.key] ?? f.default);
  return out;
}

/** Only the settings that differ from `base` (the defaults when creating, the saved ones when editing). Empty means nothing to send. */
export function friendChangedValues(options: FriendOptions, values: Record<string, FriendValue>, base?: Record<string, FriendValue> | null): Record<string, FriendValue> {
  const from = base ?? options.defaults;
  const out: Record<string, FriendValue> = {};
  for (const f of options.fields) {
    const was = f.key in from ? from[f.key] : f.default;
    if (f.key in values && values[f.key] !== was) out[f.key] = values[f.key];
  }
  return out;
}

/** The one line shown while the settings are folded: size, week length and whatever is not standard. */
export function friendSummaryLine(options: FriendOptions, values: Record<string, FriendValue>, teams: number, hours: number): string {
  const odd = options.fields.filter((f) => f.key in values && values[f.key] !== (options.defaults[f.key] ?? f.default));
  const base = hours > 0 ? `${teams} teams, ${hours}-hour weeks` : `${teams} teams, NFL weeks`; // a real NFL league has no week length: hours is 0
  if (odd.length === 0) return `${base}, standard settings`;
  const scoring = options.fields.find((f) => f.key === "scoring");
  const bits = [base];
  if (scoring) bits.push(shortScoring(friendChoiceText(scoring, values.scoring)));
  for (const f of odd) if (f.key !== "scoring") bits.push(`${f.label.toLowerCase()}: ${shortChoice(friendChoiceText(f, values[f.key]))}`);
  return bits.join(", ");
}

function shortScoring(text: string): string {
  return text.replace(/\s*\(.*\)$/, "");
}

function shortChoice(text: string): string {
  return text.split(":")[0].replace(/\s*\(.*\)$/, "").toLowerCase();
}

export type FriendRefusal = { byField: Record<string, string>; general: string };

/** Where a refused setting shows its message: at the control the server names, else the control whose name is in the message, else the group. */
export function friendRefusal(res: { reason?: string; message?: string; fields?: string[] } | null, error: unknown, fields: FriendField[]): FriendRefusal {
  const status = typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined;
  const text = (typeof error === "object" && error !== null ? (error as { message?: string }).message : "") || "";
  const message = res?.reason === "setting_not_available" ? friendReasonMessage(res.reason, res.message) : status === 422 && text && !/^Request failed/.test(text) ? text : "";
  if (!message) return { byField: {}, general: "" };
  const named = res?.fields?.filter((k) => fields.some((f) => f.key === k)) ?? [];
  if (named.length) return { byField: Object.fromEntries(named.map((k) => [k, message])), general: "" };
  const lower = message.toLowerCase();
  const hit = fields.find((f) => lower.includes(f.key.replace(/_/g, " ")) || lower.includes(f.key) || lower.includes(f.label.toLowerCase()));
  return hit ? { byField: { [hit.key]: message }, general: "" } : { byField: {}, general: message };
}

export type FriendEditOutcome =
  | { kind: "saved"; changed: number }
  | { kind: "stale"; message: string }
  | { kind: "refused"; message: string; refusal: FriendRefusal }
  | { kind: "retry"; message: string };

/** What a "save settings" answer means for the page: done, out of date (reload), refused (show it) or try again. */
export function friendEditOutcome(res: FriendEditResponse | null, error: unknown, fields: FriendField[]): FriendEditOutcome {
  if (res?.ok) return { kind: "saved", changed: res.changed?.length ?? 0 };
  if (res && friendIsStale(res.reason)) return { kind: "stale", message: friendReasonMessage(res.reason, res.message) };
  const refusal = friendRefusal(res, error, fields);
  if (refusal.general || Object.keys(refusal.byField).length) return { kind: "refused", message: refusal.general || Object.values(refusal.byField)[0], refusal };
  if (res) return { kind: "refused", message: friendReasonMessage(res.reason, res.message), refusal: { byField: {}, general: "" } };
  return { kind: "retry", message: "Could not save. Try again." };
}

export function friendEditBody(
  options: FriendOptions,
  lobby: { settings?: FriendSettingsView; teams: number; week_hours: number },
  values: Record<string, FriendValue>,
  teams: number,
  hours: number,
): FriendSettingsEditBody {
  const body: FriendSettingsEditBody = {};
  const changed = friendChangedValues(options, values, lobby.settings?.current ?? null);
  if (Object.keys(changed).length) body.settings = changed;
  if (teams !== lobby.teams) body.teams = teams;
  if (hours !== lobby.week_hours) body.week_hours = hours;
  return body;
}

/** A not-available row, written once for both pages: what cannot be chosen in a friend league and why. */
export function friendNotAvailableLines(options: FriendOptions): string[] {
  return options.not_available.map((n) => `${n.label}: ${n.reason}`);
}

// --------------------------------------------------------------------------------------------------- the lobby's words

/** "48 hour weeks: a 17 week season runs about 34 days", from the weeks THIS lobby plays (not a fixed 17). */
export function friendLobbyWeekNote(lobby: { week_hours: number; season_weeks?: number; season_days: number }): string {
  return lobby.season_weeks
    ? `${lobby.week_hours}-hour weeks: a ${lobby.season_weeks} week season runs about ${lobby.season_days} days.`
    : FRIEND_WEEK_NOTE(lobby.week_hours);
}

/**
 * When the first game runs, for a lobby that has not started, in the reader's own time zone. An automatic draft ends at the start, so the first
 * game is a week length after it (at the game time the commissioner picked, if they did). A live draft ends later: the line says "after the draft ends".
 */
export function firstGameLine(lobby: { week_hours: number; rules?: { draft?: { type?: string } | null }; game_time_utc?: string; first_game_at?: string }, nowMs: number, locale?: string, timeZone?: string): string {
  const weeks = `${lobby.week_hours} hours`;
  if (lobby.rules?.draft?.type === 'live') {
    const at = gameTimeLocalText(lobby.game_time_utc, nowMs, locale, timeZone);
    return at ? `The first game is ${weeks} after the draft ends, at ${at}.` : `The first game is ${weeks} after the draft ends.`;
  }
  const when = localDayTimeText(lobby.first_game_at ?? new Date(nowMs + lobby.week_hours * 3600000).toISOString(), locale, timeZone);
  return `The first game is ${when}.`;
}

/** The ONE short line under the seat count of a friend lobby (the draft explanation lives only in the draft list card). */
export function friendStatusNote(lobby: { is_host: boolean; can_start: boolean; ai_seats: number }): string {
  if (!lobby.is_host) return "Waiting for the commissioner to start.";
  if (!lobby.can_start) return "Starting needs 2 teams. Share the link.";
  return lobby.ai_seats > 0 ? `AI GMs hold the ${lobby.ai_seats} empty seat${lobby.ai_seats === 1 ? "" : "s"}.` : "Every seat has a manager.";
}

/** Which of the two top buttons of a commissioner's lobby is the main one: Share link until a second person is in, then Start. */
export function friendMainAction(lobby: { can_start: boolean }): "share" | "start" {
  return lobby.can_start ? "start" : "share";
}

export const FRIEND_CHANGES_SHOWN = 3;

/** The newest few changes, the rest behind "Show all". */
export function friendChangesShown<T>(lines: T[], expanded: boolean): { shown: T[]; hidden: number } {
  if (expanded || lines.length <= FRIEND_CHANGES_SHOWN) return { shown: lines, hidden: 0 };
  return { shown: lines.slice(0, FRIEND_CHANGES_SHOWN), hidden: lines.length - FRIEND_CHANGES_SHOWN };
}

/** The change list as shown: newest first, each with the server's sentence and the time in the person's own zone. */
export function friendChangeLines(changes: FriendChange[] | undefined, locale?: string, timeZone?: string): { key: string; text: string; when: string }[] {
  return [...(changes ?? [])]
    .sort((a, b) => b.seq - a.seq)
    .map((c) => ({ key: String(c.seq), text: localizeUtcTimes(c.summary, c.at, locale, timeZone), when: localDayTimeText(c.at, locale, timeZone) }));
}

// ---------------------------------------------------------------------------------------------------- the draft list

/** The pool the draft list searches, in the scoring this league plays (the public preview pool). */
export function friendPoolScoring(lobby: { settings?: FriendSettingsView }): "ppr" | "half" | "std" {
  const s = lobby.settings?.current?.scoring;
  return s === "half" || s === "std" ? s : "ppr";
}

export function friendQueueNote(count: number, max: number): string {
  return `${count} of ${max} on your list`;
}

export function friendPlayerLine(p: Pick<FriendPoolPlayer, "pos" | "team" | "bye_week">): string {
  return [p.pos, p.team, p.bye_week ? `Bye ${p.bye_week}` : ""].filter(Boolean).join(", ");
}

// ------------------------------------------------------------------------------------------------- the league pages

export function isFriendLeague(x: { kind?: string } | null | undefined): boolean {
  return x?.kind === "friends";
}

/** "Week 3 of 14". A friend league plays a week at a time, so its words never say "night" or "day". */
export function friendWeekLine(info: Pick<LeagueDayInfo, "day" | "season_days">): string {
  return `Week ${info.day} of ${info.season_days}`;
}

export function friendPaceLine(info: { cadence_hours?: number; week_label?: string }): string {
  if (!info.cadence_hours) return "";
  return info.week_label ? `${info.cadence_hours}-hour weeks, ${info.week_label.toLowerCase()}` : `${info.cadence_hours}-hour weeks`;
}

export function friendChipLines(day: { league: LeagueDayInfo & { cadence_hours?: number; week_label?: string }; you: { record: { rank: number; wins: number; losses: number; ties: number } | null } }): string[] {
  const rec = day.you.record;
  const phase = day.league.phase === "playoffs" ? "Playoffs" : day.league.phase === "complete" ? "Season complete" : "Regular season";
  const record = rec ? `${ordinal(rec.rank)}, ${rec.ties > 0 ? `${rec.wins}-${rec.losses}-${rec.ties}` : `${rec.wins}-${rec.losses}`}` : "";
  return [friendWeekLine(day.league), phase, friendPaceLine(day.league), record].filter(Boolean);
}

export function friendThisWeekTitle(info: Pick<LeagueDayInfo, "day">): string {
  return `Week ${info.day}`;
}

export function friendTonightText(t: LeagueTonight | null): { title: string; note: string } {
  if (!t) return { title: "No game this week", note: "" };
  if (t.kind === "bye") return { title: "Bye week", note: "Your team rests this week." };
  if (t.kind === "eliminated") return { title: "Season over for your team", note: "You are out of the playoffs." };
  return { title: t.opponent ? `${t.home ? "vs" : "at"} ${t.opponent.name}` : "Game this week", note: "" };
}

export function friendLastText(last: LeagueLastResult | null): { title: string; note: string } | null {
  if (!last?.you) return null;
  const { result, your_pts, opp_pts, opponent } = last.you;
  const word = result === "win" ? "won" : result === "loss" ? "lost" : "tied";
  return { title: `Last week: ${word} ${your_pts} to ${opp_pts}`, note: `vs ${opponent}` };
}

export function friendLineupStatus(ai: boolean, closed: boolean, away?: LeagueAway | null): string {
  if (ai) return away ? awayTakenText(away) : LEAGUE_AI_RUNNING;
  if (closed) return "Moves are closed until the games are played.";
  return "Set your lineup before the week locks. It sets itself if you are away.";
}

export function friendLineupTitle(day: { league: Pick<LeagueDayInfo, "day"> } | null): string {
  return day ? `Lineup, week ${day.league.day}` : "Lineup";
}

export function friendListLine(l: { status: string; day: number; season_days: number; week_label?: string; cadence_hours?: number }): string {
  if (l.status === "open") return FRIEND_LIST_DRAFTING;
  if (l.status === "playing") return `Week ${Math.min(l.season_days, Math.max(1, l.day + 1))} of ${l.season_days}`;
  if (l.status === "cancelled") return "Cancelled";
  return "Season complete";
}

export function friendListTag(l: { status: string }): string {
  return l.status === "open" ? FRIEND_LIST_DRAFTING : l.status === "playing" ? "Playing" : l.status === "complete" ? "Final" : "Cancelled";
}

export function friendHostLine(extras: Pick<FriendLeagueExtras, "is_host" | "host_team">): string {
  if (extras.is_host) return FRIEND_HOST_YOU;
  return extras.host_team ? `Commissioner: ${extras.host_team}` : "";
}

export function friendFinalNote(): string {
  return FRIEND_NOT_RANKED;
}
