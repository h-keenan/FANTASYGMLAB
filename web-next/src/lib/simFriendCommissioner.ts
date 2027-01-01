// Twin file: web-next/src/lib/simFriendCommissioner.ts and mobile/src/lib/simFriendCommissioner.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend leagues, the commissioner's page: the response types, the rows, the words and the small rules both pages share.
// Pure, no React. Backend: modules/sim/friend_commissioner.py (docs/fantasy-sim-api.md, "Commissioner tools for friend leagues"). The
// `friend.commissioner` block rides on GET /leagues/{id}; with the server flag off it is missing and nothing here draws anything.
import type { RuleSwitches } from "./simFriendRules.ts";
import { countdownText, localDayTimeText, localTimeText, parseWhen } from "./simLeagues.ts";

// ----------------------------------------------------------------------------------------------------------- types

/** `removed` only before the start: a person the commissioner removed from the lobby (they can be invited back). */
export type SeatState = "person" | "ai" | "open" | "removed";

export interface CommissionerSeat {
  team_id: string;
  team_name: string;
  state: SeatState;
  is_you: boolean;
  is_host: boolean;
  ai_running: boolean;
  /** True when nobody moves this team: "AI GM takes over" is off and its manager is away or gone. Missing in an older answer. */
  untouched?: boolean;
}

export interface CommissionerTool {
  available: boolean;
  /** Why it is not available (empty when it is). */
  reason: string;
  /** The server's plain sentence for that reason (empty when available). */
  message: string;
}

export interface CommissionerTeamTool extends CommissionerTool {
  /** The team ids this tool can act on right now. */
  teams?: string[];
}

export interface CommissionerTools {
  rename: CommissionerTool & { current: string; max_length: number };
  week_length: CommissionerTool & { current: number; choices: { hours: number; label: string }[] };
  /** `current` and the choices are UTC hours as "HH:MM". */
  game_time: CommissionerTool & { current: string; unit: string; choices: string[] };
  extend: CommissionerTool & { choices: number[]; extended_hours: number };
  pause: CommissionerTool & { days_left: number; longest_days: number };
  resume: CommissionerTool;
  remove_member: CommissionerTeamTool;
  hand_to_ai: CommissionerTeamTool;
  open_seat: CommissionerTeamTool;
  close_seat: CommissionerTeamTool;
  invite_back: CommissionerTeamTool;
  transfer: CommissionerTeamTool;
  /** The league's on or off switches (AI GM takes over, best lineup, free pickups). `keys` are the ones this league has. */
  rules?: CommissionerTool & { keys: string[] };
  /** Before the start only: who can join ("invite" or "public") and the league code. */
  visibility?: CommissionerTool & { current: "invite" | "public" };
  new_code?: CommissionerTool & { code: string };
}

export interface CommissionerClock {
  week_hours: number;
  week_label: string;
  /** UTC "HH:MM". */
  game_time_utc: string;
  next_due_at: string | null;
  extended_hours: number;
}

export interface CommissionerPause {
  paused: boolean;
  since: string | null;
  resumes_by: string | null;
  max_hours: number;
  budget_hours: number;
  days_left: number;
  remaining_seconds: number | null;
}

export interface CommissionerLocked {
  locked: boolean;
  reason: string;
  message: string;
}

export interface CommissionerNotAvailable {
  available: boolean;
  reason: string;
  message: string;
}

/** `friend.commissioner` of GET /leagues/{id}. Every member gets seats, clock and pause; only the commissioner gets `tools`. */
export interface FriendCommissioner {
  /** `lobby` for a league that has not started: the same tools page, with the tools that fit before the first game. */
  stage?: "lobby";
  is_commissioner: boolean;
  /** False until the server's commissioner tables exist: then there are no tools to show. */
  available: boolean;
  seats: CommissionerSeat[];
  /** The league's switches as they are now (the commissioner can change them while the season runs). */
  switches?: RuleSwitches;
  clock: CommissionerClock;
  pause: CommissionerPause;
  tools: CommissionerTools | null;
  locked: Record<string, CommissionerLocked>;
  not_available: Record<string, CommissionerNotAvailable>;
}

/** GET /lobbies/{code}/commissioner: the block of a lobby that has not started (`stage` "lobby"), tools only for its commissioner. */
export interface LobbyCommissionerResponse {
  ok: boolean;
  reason: string;
  message?: string;
  commissioner?: FriendCommissioner;
  name?: string;
  code?: string;
}

export type CommissionerAction =
  | "rename"
  | "week-length"
  | "game-time"
  | "extend"
  | "pause"
  | "resume"
  | "remove"
  | "hand-to-ai"
  | "open"
  | "close"
  | "invite-back"
  | "make-commissioner"
  | "visibility"
  | "new-code"
  | "rules";

export interface CommissionerResponse {
  ok: boolean;
  reason: string;
  message?: string;
  changed?: boolean;
  name?: string;
  week_hours?: number;
  game_time_utc?: string;
  next_due_at?: string | null;
  moved?: boolean;
  note?: string;
  extended_hours?: number;
  paused?: boolean;
  paused_at?: string | null;
  resumes_by?: string | null;
  team_id?: string;
  barred?: boolean;
  is_host?: boolean;
  /** `new-code`: the league's new code. `visibility`: who can join now. */
  code?: string;
  visibility?: string;
  /** `rules`: what each switch is now, and for each one that changed when it counts from. */
  switches?: Record<string, boolean>;
  takes_effect?: Record<string, string>;
  /** `remove` and `hand-to-ai`: true when nobody runs the team now. */
  untouched?: boolean;
}

// ------------------------------------------------------------------------------------------------------------ words

export const COMMISSIONER_TITLE = "Commissioner tools";
export const COMMISSIONER_ENTRY_NOTE = "Change the clock, pause the league or manage teams";
export const COMMISSIONER_BACK_LABEL = "League";
export const COMMISSIONER_LOAD_ERROR = "Could not load the commissioner tools. Try again.";
export const COMMISSIONER_NOT_AVAILABLE = { title: "Commissioner tools are not available", subtitle: "They are not switched on for this league yet." };
export const COMMISSIONER_NOT_YOU = { title: "Only the commissioner can use these", subtitle: "Ask the commissioner of your league if something needs changing." };
export const COMMISSIONER_TEAMS_TITLE = "Teams";
export const COMMISSIONER_DONE = "Done";
export const COMMISSIONER_TRY_AGAIN = "Could not save. Try again.";
export const COMMISSIONER_STALE = "The game time changed. Check the new time and try again.";
export const COMMISSIONER_NOTHING_CHANGED = "Nothing changed.";
export const COMMISSIONER_RENAME_LABEL = "Save name";
export const COMMISSIONER_WEEK_LABEL = "Save week length";
export const COMMISSIONER_TIME_LABEL = "Save game time";
export const COMMISSIONER_PAUSE_LABEL = "Pause the league";
export const COMMISSIONER_RESUME_LABEL = "Resume the league";
/** The server's own words for a tool the pause locks. */
export const COMMISSIONER_REASONS_PAUSED = "The league is paused. Resume it first.";
export const COMMISSIONER_KEEP = "Keep as it is";
export const COMMISSIONER_YOUR_TEAM = "This is your team. To step down, make someone else commissioner first.";
export const COMMISSIONER_RULES_TITLE = "League rules";
export const COMMISSIONER_RULES_LABEL = "Save rules";
export const COMMISSIONER_RULES_NOTE = "Changes count from the next game that runs. Games already played never change.";
export const COMMISSIONER_NO_ACTIONS = "Nothing to do for this team right now.";

const REASON_TEXT: Record<string, string> = {
  league_not_found: "We could not find that league.",
  not_host: "Only the commissioner can do that.",
  not_started: "The league is still drafting. This works once the season starts.",
  league_complete: "The season is over.",
  paused: COMMISSIONER_REASONS_PAUSED,
  not_paused: "The league is not paused.",
  too_late: "The next game is about to run. Try again after it.",
  stale: COMMISSIONER_STALE,
  busy: "A game is being played right now. Try again in a minute.",
  limit_reached: "The next game was already pushed back as far as it can go.",
  seat_not_found: "There is no one on that team.",
  cannot_remove_self: "You cannot remove yourself. Make someone else commissioner, or leave the league.",
  person_in_seat: "A person runs that team. Remove them first.",
  not_active_member: "That person is not an active manager in this league.",
  cannot_transfer_self: "You are already the commissioner.",
  commissioner_unavailable: "Commissioner tools are not set up yet.",
  friend_leagues_unavailable: "Friends leagues are not available right now. Try again later.",
  sim_storage_unavailable: "Friends leagues are not available yet. Try again later.",
};

/** A plain sentence for a commissioner reason. The server's own message wins when it sent one (it knows the numbers). */
export function commissionerReasonMessage(reason: string, message?: string): string {
  if (message && !/^Request failed/.test(message)) return message;
  return REASON_TEXT[reason] ?? COMMISSIONER_TRY_AGAIN;
}

// -------------------------------------------------------------------------------------------------- what is on screen

export function commissionerOf(friend: { commissioner?: FriendCommissioner } | null | undefined): FriendCommissioner | null {
  return friend?.commissioner ?? null;
}

/** The "Commissioner tools" entry on the league home: only for the commissioner, and only when the server sent tools. */
export function commissionerEntryShown(friend: { commissioner?: FriendCommissioner } | null | undefined): boolean {
  return Boolean(friend?.commissioner?.tools);
}

export function commissionerPath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/commissioner`;
}

export type CommissionerPage = "off" | "not_you" | "ready";

/** What the commissioner page shows for a league answer: nothing (flag off or tools not set up), a plain "only the commissioner", or the tools. */
export function commissionerPage(friend: { commissioner?: FriendCommissioner } | null | undefined): CommissionerPage {
  const c = commissionerOf(friend);
  if (!c || !c.available) return "off";
  return c.tools ? "ready" : "not_you";
}

// ------------------------------------------------------------------------------------------------------------- times

/** The ISO time of a UTC "HH:MM" game time on the UTC day of `nowMs`: a stand-in to show it in the person's own zone. */
function utcClockToIso(hhmm: string, nowMs: number): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Number(m[1]), Number(m[2]))).toISOString();
}

/** "9:00 PM EST": the league's game time in the person's own zone (zone and locale injectable for tests). */
export function gameTimeLocalText(hhmm: string | null | undefined, nowMs: number, locale?: string, timeZone?: string): string {
  const iso = hhmm ? utcClockToIso(hhmm, nowMs) : null;
  return iso ? localTimeText(iso, locale, timeZone) : "";
}

/** The UTC hour to send for a "HH:MM" choice. */
export function gameHourOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2));
}

function localMinutesOfDay(iso: string, locale?: string, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat(locale ?? "en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** Every game time the server offers, written in the person's own zone and ordered by their clock (not by UTC). `key` is the UTC "HH:MM" to send. */
export function gameTimeChoices(choices: string[], nowMs: number, locale?: string, timeZone?: string): { key: string; label: string }[] {
  const rows: { key: string; label: string; at: number }[] = [];
  for (const key of choices) {
    const iso = utcClockToIso(key, nowMs);
    if (!iso) continue;
    const label = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
    rows.push({ key, label, at: localMinutesOfDay(iso, locale, timeZone) });
  }
  return rows.sort((a, b) => a.at - b.at).map(({ key, label }) => ({ key, label }));
}

/**
 * A log line the server wrote with a time of day in UTC ("moved game time from 02:00 to 03:00 UTC") says it in the reader's own zone
 * instead. The day is the day of the change (`atIso`), so the zone's daylight rules are the ones of that day. People never read UTC.
 */
export function localizeUtcTimes(text: string, atIso: string | null | undefined, locale?: string, timeZone?: string): string {
  const base = parseWhen(atIso) ?? Date.now();
  const local = (hhmm: string) => gameTimeLocalText(hhmm, base, locale, timeZone);
  // "02:00 UTC" and "from 02:00 to 03:00 UTC" (one UTC at the end of a pair).
  return text.replace(/\b(\d{1,2}:\d{2})(?: (to|and) (\d{1,2}:\d{2}))? UTC\b/g, (whole, first: string, joiner?: string, second?: string) => {
    const a = local(first);
    const b = second ? local(second) : "";
    return a && (!second || b) ? (second ? `${a} ${joiner} ${b}` : a) : whole;
  });
}

export function nextGameText(iso: string | null | undefined, locale?: string, timeZone?: string): string {
  const text = localDayTimeText(iso, locale, timeZone);
  return text ? `Next game: ${text}` : "";
}

// ------------------------------------------------------------------------------------------------------------- rows

export type ToolKey = "rename" | "week_length" | "game_time" | "extend" | "pause" | "rules" | "visibility" | "new_code";

export interface CommissionerRow {
  key: ToolKey;
  title: string;
  /** The current value, in words. */
  value: string;
  /** The row opens its sheet only when this is true; otherwise it shows `message` and is not a button. */
  available: boolean;
  message: string;
  /** What the sheet's one action is when the pause row is a resume. */
  mode?: "pause" | "resume";
}

function weekText(hours: number, label: string): string {
  return label ? `${hours} hours (${label})` : `${hours} hours`;
}

/** The days of pause a season allows, from the server's own budget. */
export function pauseBudgetDays(p: Pick<CommissionerPause, "budget_hours">): number {
  return Math.round(p.budget_hours / 24);
}

export function pauseValue(c: Pick<FriendCommissioner, "pause" | "tools">, locale?: string, timeZone?: string): string {
  if (c.pause.paused) {
    const ends = localDayTimeText(c.pause.resumes_by, locale, timeZone);
    return `${ends ? `Paused. Starts again by ${ends}.` : "Paused."} Resume to change the clock.`;
  }
  const days = c.tools?.pause.days_left ?? c.pause.days_left;
  return `${trimDays(days)} of ${pauseBudgetDays(c.pause)} pause days left this season`;
}

export function trimDays(days: number): string {
  return Number.isInteger(days) ? String(days) : days.toFixed(1);
}

/** The five rows of the commissioner page, each with its current value. A tool the server says is not available keeps its row and its message. */
export function commissionerRows(c: FriendCommissioner, nowMs: number, locale?: string, timeZone?: string): CommissionerRow[] {
  const t = c.tools;
  if (!t) return [];
  if (c.stage === "lobby") return lobbyCommissionerRows(c, nowMs, locale, timeZone);
  const paused = c.pause.paused;
  const pauseTool = paused ? t.resume : t.pause;
  const next = nextGameText(c.clock.next_due_at, locale, timeZone);
  // While paused the top row says so once and is the way out; the rows it locks show only their value.
  const locked = (message: string) => (paused && message === COMMISSIONER_REASONS_PAUSED ? "" : message);
  const pauseRow: CommissionerRow = { key: "pause", title: paused ? COMMISSIONER_RESUME_LABEL : "Pause", value: pauseValue(c, locale, timeZone), available: pauseTool.available, message: pauseTool.message, mode: paused ? "resume" : "pause" };
  const rows: CommissionerRow[] = [
    { key: "rename", title: "League name", value: t.rename.current, available: t.rename.available, message: t.rename.message },
    { key: "week_length", title: "Week length", value: weekText(t.week_length.current, c.clock.week_label), available: t.week_length.available, message: locked(t.week_length.message) },
    { key: "game_time", title: "Game time", value: gameTimeLocalText(t.game_time.current, nowMs, locale, timeZone), available: t.game_time.available, message: locked(t.game_time.message) },
    {
      key: "extend",
      title: "More time",
      value: next || (paused ? "No game time while paused" : "No game time yet"),
      available: t.extend.available,
      message: locked(t.extend.message),
    },
  ];
  const sw = c.switches ? Object.values(c.switches) : [];
  if (t.rules && sw.length) {
    rows.push({ key: "rules", title: COMMISSIONER_RULES_TITLE, value: sw.map((x) => x.text).join(". "), available: t.rules.available, message: t.rules.message });
  }
  return paused ? [pauseRow, ...rows] : [...rows, pauseRow];
}

export const VISIBILITY_WORDS = { invite: "Invite only", public: "Public" } as const;

/** The rows before the start: the league name, who can join and the code. The clock and the pause begin with the season. */
function lobbyCommissionerRows(c: FriendCommissioner, nowMs: number, locale?: string, timeZone?: string): CommissionerRow[] {
  const t = c.tools!;
  const rows: CommissionerRow[] = [{ key: "rename", title: "League name", value: t.rename.current, available: t.rename.available, message: t.rename.message }];
  if (t.visibility) rows.push({ key: "visibility", title: "Who can join", value: VISIBILITY_WORDS[t.visibility.current] ?? t.visibility.current, available: t.visibility.available, message: t.visibility.message });
  if (t.game_time?.available) rows.push({ key: "game_time", title: "Game time", value: t.game_time.current ? gameTimeLocalText(t.game_time.current, nowMs, locale, timeZone) : "Set at the start", available: true, message: "" });
  if (t.new_code) rows.push({ key: "new_code", title: "League code", value: t.new_code.code, available: t.new_code.available, message: t.new_code.message });
  return rows;
}

/** The line a row shows: its value, and when the tool is not available, the server's reason after it. */
export function commissionerRowLine(row: CommissionerRow): string {
  return !row.available && row.message ? `${row.value}. ${row.message}` : row.value;
}

/** One quiet line for what the engine cannot do (trades between people, waiver choice). Null when the server named nothing. */
export function commissionerNotAvailableLine(c: Pick<FriendCommissioner, "not_available">): string | null {
  const keys = Object.keys(c.not_available ?? {}).filter((k) => c.not_available[k] && c.not_available[k].available === false);
  const words: string[] = [];
  if (keys.includes("trades")) words.push("trade approval");
  if (keys.includes("waivers")) words.push("waiver rules");
  return words.length ? `Not available yet: ${words.join(" and ")}.` : null;
}

// ------------------------------------------------------------------------------------------------------------- sheets

export const EXTEND_NOTE = "Everyone gets more time to set lineups. The next game moves back by what you pick.";

export function pauseExplain(c: Pick<FriendCommissioner, "pause" | "tools">): string {
  const longest = c.tools?.pause.longest_days ?? c.pause.max_hours / 24;
  return `Pausing stops the clock. No game runs while it is paused, and everyone can still set lineups and make claims. It starts again by itself after at most ${trimDays(longest)} days. This league has ${trimDays(c.tools?.pause.days_left ?? c.pause.days_left)} of ${pauseBudgetDays(c.pause)} pause days left this season.`;
}

export function resumeExplain(c: Pick<FriendCommissioner, "pause">, nowMs: number, locale?: string, timeZone?: string): string {
  const ends = localDayTimeText(c.pause.resumes_by, locale, timeZone);
  const left = c.pause.remaining_seconds;
  const wait = left !== null && left > 0 ? countdownText(new Date(nowMs + left * 1000).toISOString(), nowMs) : "";
  const parts = [ends ? `The league is paused. It starts again by itself by ${ends}.` : "The league is paused."];
  if (wait) parts.push(`Resuming now restarts the clock with the time that was left, ${wait}.`);
  return parts.join(" ");
}

// ------------------------------------------------------------------------------------------------------ the request

/** The path after `/commissioner/` for an action (team actions name the team). */
export function commissionerRoute(action: CommissionerAction, teamId?: string): string {
  const team = action === "remove" || action === "hand-to-ai" || action === "open" || action === "close" || action === "invite-back" || action === "make-commissioner";
  return team ? `teams/${encodeURIComponent(teamId ?? "")}/${action}` : action;
}

/** `extend` sends the game time you are looking at, so a double tap or a second device is answered `stale` instead of pushing twice. */
export function extendBody(hours: number, expectedNextDueAt: string): { hours: number; expected_next_due_at: string } {
  return { hours, expected_next_due_at: expectedNextDueAt };
}

/** The switches that changed, in the body the rules route takes. */
export function rulesRouteBody(picked: Record<string, boolean>, current: Record<string, boolean>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(picked).filter(([k, v]) => v !== current[k]));
}

export function weekLengthBody(hours: number): { week_hours: number } {
  return { week_hours: hours };
}

/** The person's own IANA time zone ("America/New_York"), or undefined when the device does not say. */
export function viewerTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Game time goes out as a UTC hour, plus the person's own zone so the league keeps the same wall-clock time through daylight saving. */
export function gameTimeBody(hhmm: string, timeZone?: string): { game_hour: number; time_zone?: string } {
  return timeZone ? { game_hour: gameHourOf(hhmm), time_zone: timeZone } : { game_hour: gameHourOf(hhmm) };
}

// ----------------------------------------------------------------------------------------------------- the answer

export interface OutcomeContext {
  teamName?: string;
  hours?: number;
  locale?: string;
  timeZone?: string;
}

export type CommissionerOutcome =
  | { kind: "done"; changed: boolean; lines: string[] }
  | { kind: "stale"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "retry"; message: string };

function doneLines(action: CommissionerAction, res: CommissionerResponse, ctx: OutcomeContext, nowMs: number): string[] {
  const team = ctx.teamName ?? "that team";
  const next = nextGameText(res.next_due_at, ctx.locale, ctx.timeZone);
  const note = res.note ? [res.note] : [];
  switch (action) {
    case "rename":
      return [res.changed === false ? "That is already the name." : `The league is now called ${res.name}.`];
    case "week-length":
      return [res.changed === false ? COMMISSIONER_NOTHING_CHANGED : `Weeks now take ${res.week_hours} hours.`, ...note, next].filter(Boolean);
    case "game-time":
      return [res.changed === false ? COMMISSIONER_NOTHING_CHANGED : `Games now run at ${gameTimeLocalText(res.game_time_utc, nowMs, ctx.locale, ctx.timeZone)}.`, ...note, next].filter(Boolean);
    case "extend":
      return [`Everyone has ${ctx.hours} more hours.`, next].filter(Boolean);
    case "pause": {
      const ends = localDayTimeText(res.resumes_by, ctx.locale, ctx.timeZone);
      return ["The league is paused.", ends ? `It starts again by itself by ${ends}.` : ""].filter(Boolean);
    }
    case "resume":
      return ["The league is running again.", next].filter(Boolean);
    case "rules":
      return res.changed === false ? [COMMISSIONER_NOTHING_CHANGED] : ["Saved.", ...Object.values(res.takes_effect ?? {}).filter((v, i, all) => all.indexOf(v) === i)];
    case "remove":
      return [res.untouched ? `The person who ran ${team} is out of the league. The team stays as it is and is open for a new manager, until you hand it to an AI GM.` : `The person who ran ${team} is out of the league. An AI GM runs the team now.`];
    case "hand-to-ai":
      return [`An AI GM runs ${team} now. The person can take an open seat later.`];
    case "open":
      return [`${team} is open. Anyone with the league code can take it over.`];
    case "close":
      return [`${team} is closed. An AI GM keeps running it.`];
    case "invite-back":
      return [`${team} is open for the person you removed to come back.`];
    case "visibility":
      return [res.changed === false ? COMMISSIONER_NOTHING_CHANGED : res.visibility === "public" ? "The league is public now. Anyone can find it in the list." : "The league is invite only now. People need the code."];
    case "new-code":
      return [`The new code is ${res.code}. The old code and old links no longer work. People already in stay in.`];
    case "make-commissioner":
      return [res.is_host === false ? "That person left, so the role went to the longest standing member." : `The person who runs ${team} is the commissioner now.`];
  }
}

/** What an answer means for the page: done (with the lines to say), stale (the game time moved: look again), refused (say why) or try again. */
export function commissionerOutcome(action: CommissionerAction, res: CommissionerResponse | null, error: unknown, nowMs: number, ctx: OutcomeContext = {}): CommissionerOutcome {
  if (res?.ok) return { kind: "done", changed: res.changed !== false, lines: doneLines(action, res, ctx, nowMs) };
  if (res?.reason === "stale") return { kind: "stale", message: COMMISSIONER_STALE };
  if (res) return { kind: "refused", message: commissionerReasonMessage(res.reason, res.message) };
  const status = typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined;
  const text = (typeof error === "object" && error !== null ? (error as { message?: string }).message : "") || "";
  if (status === 422 && text && !/^Request failed/.test(text)) return { kind: "refused", message: text };
  return { kind: "retry", message: COMMISSIONER_TRY_AGAIN };
}

// --------------------------------------------------------------------------------------------------------- the teams

export type SeatActionKey = "remove" | "hand-to-ai" | "open" | "close" | "invite-back" | "make-commissioner";

export interface SeatAction {
  action: SeatActionKey;
  label: string;
  /** One line under the button saying what happens. */
  note: string;
  /** Needs a second step that says in plain words what happens. */
  confirm: boolean;
  /** Only removing someone is red. */
  danger: boolean;
}

/** Who runs a team, in a few words. */
export function seatLine(seat: CommissionerSeat): string {
  if (seat.state === "removed") return "Removed. They cannot join with the code until you invite them back.";
  const who = seat.state === "person" ? (seat.is_you ? "You" : "A person") : seat.state === "ai" ? "AI GM" : seat.untouched ? "Open, nobody runs it until a new manager takes it" : "Open for a new manager";
  return seat.is_host ? `${who}, commissioner` : who;
}

export function seatTagLabel(seat: CommissionerSeat): string {
  if (seat.state === "removed") return "Removed";
  return seat.state === "open" ? "Open" : seat.state === "ai" ? "AI GM" : seat.is_host ? "Commissioner" : "";
}

export function seatsSummary(seats: CommissionerSeat[]): string {
  if (seats.some((s) => s.state === "removed")) seats = seats.filter((s) => s.state !== "removed");
  const people = seats.filter((s) => s.state === "person").length;
  const open = seats.filter((s) => s.state === "open").length;
  const ai = seats.length - people - open;
  const bits = [`${people} ${people === 1 ? "person" : "people"}`, `${ai} AI GM${ai === 1 ? "" : "s"}`];
  if (open) bits.push(`${open} open ${open === 1 ? "seat" : "seats"}`);
  return bits.join(", ");
}

const has = (tool: CommissionerTeamTool | undefined, id: string) => Boolean(tool?.available && tool.teams?.includes(id));

/** Only the actions that fit this seat and that the server says work right now. */
export function seatActions(seat: CommissionerSeat, tools: CommissionerTools | null, lobby = false): SeatAction[] {
  if (!tools || seat.is_you) return [];
  const out: SeatAction[] = [];
  const id = seat.team_id;
  if (seat.state === "removed") {
    if (has(tools.invite_back, id)) out.push({ action: "invite-back", label: "Invite back", note: "They can join with the code again.", confirm: false, danger: false });
  } else if (seat.state === "person") {
    if (has(tools.hand_to_ai, id)) out.push({ action: "hand-to-ai", label: "Hand to AI GM", note: "An AI GM runs the team. The person can take an open seat later.", confirm: false, danger: false });
    if (has(tools.transfer, id)) out.push({ action: "make-commissioner", label: "Make commissioner", note: "They get these tools and you lose them.", confirm: true, danger: false });
    if (has(tools.remove_member, id)) out.push({ action: "remove", label: "Remove", note: lobby ? "They leave the lobby and cannot join with the code unless you invite them back." : "They leave the league and cannot come back unless you invite them.", confirm: true, danger: true });
  } else if (seat.state === "ai") {
    if (has(tools.open_seat, id)) out.push({ action: "open", label: "Open for a new manager", note: "Anyone with the league code can take this team as it stands.", confirm: false, danger: false });
    if (has(tools.invite_back, id)) out.push({ action: "invite-back", label: "Invite back", note: "Opens the team for the person you removed.", confirm: false, danger: false });
  } else if (has(tools.close_seat, id)) {
    out.push(seat.untouched
      ? { action: "close", label: "Hand to AI GM", note: "An AI GM runs the team from now on, even with the AI GM switch off.", confirm: false, danger: false }
      : { action: "close", label: "Close the seat", note: "An AI GM keeps running the team.", confirm: false, danger: false });
  }
  return out;
}

/** When a seat has no actions: the server's reason for the tool that would apply, else a plain line. */
export function seatBlockedText(seat: CommissionerSeat, tools: CommissionerTools | null): string {
  if (seat.is_you) return COMMISSIONER_YOUR_TEAM;
  if (!tools) return COMMISSIONER_NO_ACTIONS;
  const tool = seat.state === "person" ? tools.remove_member : seat.state === "removed" ? tools.invite_back : seat.state === "open" ? tools.close_seat : tools.open_seat;
  return !tool.available && tool.message ? tool.message : COMMISSIONER_NO_ACTIONS;
}

/** The second step for Remove and Make commissioner, in plain words. */
export function seatConfirmText(action: SeatActionKey, teamName: string, lobby = false): string {
  if (action === "remove" && lobby) {
    return `Remove the person who runs ${teamName}? They leave the lobby and cannot join with the code unless you invite them back.`;
  }
  if (action === "remove") {
    return `Remove the person who runs ${teamName}? They leave the league and cannot come back unless you invite them back. An AI GM runs the team and keeps its players and record.`;
  }
  if (action === "make-commissioner") {
    return `Make the person who runs ${teamName} the commissioner? They get these tools and you lose them. You cannot take it back yourself.`;
  }
  return "";
}

export function seatConfirmLabel(action: SeatActionKey): string {
  return action === "remove" ? "Remove" : "Make commissioner";
}

// ------------------------------------------------------------------------------------------------- a paused league

/** For every member: a paused league says so and when it starts again. Null when it is running. */
export function friendPauseBanner(
  league: { paused?: boolean } | null | undefined,
  friend: { commissioner?: FriendCommissioner } | null | undefined,
  locale?: string,
  timeZone?: string,
): string | null {
  const pause = friend?.commissioner?.pause;
  if (!league?.paused && !pause?.paused) return null;
  const ends = parseWhen(pause?.resumes_by) !== null ? localDayTimeText(pause?.resumes_by, locale, timeZone) : "";
  const when = ends ? `Games start again by ${ends}, or sooner if the commissioner resumes the league.` : "Games start again when the commissioner resumes the league.";
  return `The league is paused. ${when} You can still set your lineup and make claims.`;
}
