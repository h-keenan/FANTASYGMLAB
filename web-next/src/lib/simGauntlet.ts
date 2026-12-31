// Twin file: web-next/src/lib/simGauntlet.ts and mobile/src/lib/simGauntlet.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The Gauntlet: the response types of /v1/sim/gauntlet*, and the words and view helpers the entry card, the page for each stage, the knockout
// night board and the past Gauntlets use. Pure, no React. Backend: modules/sim/gauntlet_views.py (docs/fantasy-sim-api.md, "The Gauntlet").
// AI GMs are always counted apart from people: a bot is never described as a person. Nothing here promises a badge or a card style.
import { isLeaguesOff, localDayTimeText, ordinal, parseWhen, recordText, type LeagueDayResponse, type LeagueEnvelope } from "./simLeagues.ts";
import { simErrorText } from "./simErrorText.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type GauntletStage = "none" | "signup" | "waiting" | "pool_stage" | "knockout" | "finished" | "put_off";
export const GAUNTLET_STAGES: GauntletStage[] = ["none", "signup", "waiting", "pool_stage", "knockout", "finished", "put_off"];

export interface GauntletTimes {
  opens_at: string;
  closes_at: string;
  starts_at: string;
  first_night_at: string;
  pool_stage_ends_at: string;
  knockout_at: string[];
  ends_at: string;
}

export interface GauntletRules {
  pool_size: number;
  pool_nights: number;
  advance_per_pool: number;
  knockout_nights: number;
  min_entrants: number;
  team_name_max: number;
  free: boolean;
  steps: number[] | null;
  summary: string;
}

/** The honest count. `ai_gms` is its own number; `basis` is signup (a projection), draw, or cut (who is still in). */
export interface GauntletField {
  people: number;
  ai_gms: number | null;
  teams: number | null;
  pools: number | null;
  projected: boolean;
  people_entered: number;
  basis: "signup" | "draw" | "cut" | string;
  counted_at: string | null;
}

export interface GauntletStep {
  key: string;
  label: string;
  teams: number;
  people: number | null;
  ai_gms: number | null;
  status: "done" | "current" | "upcoming";
  projected: boolean;
}

export interface GauntletPoolRef {
  league_id: string;
  pool_no: number;
  name: string;
  team_id: string | null;
  team_name: string;
  status: string;
  day: number;
  next_due_at: string | null;
  started: boolean;
}

export interface GauntletFinish {
  season: number;
  finish: "champion" | "final" | "night_2" | "night_1" | "pool" | string;
  label: string;
  place: number | null;
  of: number | null;
  pool_no: number | null;
  pool_rank: number | null;
  team_name: string | null;
  record: { wins: number; losses: number; ties: number } | null;
  counts: { people_entered: number | null; teams: number | null; people_in_field: number | null; ai_gms_in_field: number | null };
}

export interface GauntletPoolResult {
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  advanced: boolean;
}

export type GauntletYouStatus = "not_entered" | "entered" | "in_pools" | "alive" | "out" | "left" | "champion" | "put_off" | string;

export interface GauntletYou {
  entered: boolean;
  left: boolean;
  team_name: string | null;
  status: GauntletYouStatus;
  pool: GauntletPoolRef | null;
  alive: boolean | null;
  pool_result: GauntletPoolResult | null;
  finish: GauntletFinish | null;
}

export interface GauntletChampion {
  pool_no: number;
  name: string;
  score: number;
}

export interface GauntletNext {
  night: number;
  label: string;
  at: string;
}

/** `GET /gauntlet`. Stages after `none` always carry times, rules and `you`; a view is built only when they are there. */
export interface GauntletStateResponse extends LeagueEnvelope {
  state?: GauntletStage | string;
  season?: number;
  name?: string;
  free?: boolean;
  times?: GauntletTimes;
  rules?: GauntletRules;
  field?: GauntletField;
  ladder?: GauntletStep[];
  pools?: number | null;
  champion?: GauntletChampion | null;
  you?: GauntletYou | null;
  schedule?: { pool_day: number; pool_nights: number };
  next_night?: GauntletNext;
  put_off?: { needed: number; entered: number };
  needs_more?: number;
  /** The prize line, sent only while card styles are switched on. */
  prize?: string;
}

export interface Gauntlet {
  stage: GauntletStage;
  season: number;
  name: string;
  times: GauntletTimes | null;
  rules: GauntletRules;
  field: GauntletField | null;
  ladder: GauntletStep[];
  champion: GauntletChampion | null;
  you: GauntletYou | null;
  poolDay: number;
  poolNights: number;
  next: GauntletNext | null;
  putOff: { needed: number; entered: number } | null;
  needsMore: number;
  message: string;
}

export interface GauntletEnterResponse extends LeagueEnvelope {
  entered?: boolean;
  changed?: boolean;
  team_name?: string;
  entrants?: number;
}

export interface GauntletLeaveResponse extends LeagueEnvelope {
  left?: boolean;
  changed?: boolean;
}

export interface GauntletNightRow {
  rank: number;
  pool_no: number;
  team_id: string;
  name: string;
  is_person: boolean;
  is_you: boolean;
  score: number | null;
  pool_rank: number;
  advanced: boolean | null;
  line: "advance" | "out" | string;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
}

export interface GauntletNightResponse extends LeagueEnvelope {
  night?: number;
  label?: string;
  final?: boolean;
  played?: number;
  field?: number;
  keep?: number;
  cut_line?: { after_rank: number; score: number | null; next_best_out: number | null };
  at?: string;
  total?: number;
  page?: number;
  page_size?: number;
  items?: GauntletNightRow[];
  me?: GauntletNightRow | null;
  people?: number | null;
  ai_gms?: number | null;
}

export interface GauntletPast {
  season: number;
  name: string;
  status: string;
  finished_at: string | null;
  people_entered: number;
  teams: number | null;
  pools: number | null;
  steps: number[] | null;
  champion: { pool_no: number; team_id: string; name: string; is_person: boolean; is_you: boolean; score: number } | null;
  you: GauntletFinish | null;
}

export interface GauntletResultsResponse extends LeagueEnvelope {
  results?: GauntletPast[];
}

// -------------------------------------------------------------------------------------------------------------- words

export const GAUNTLET_TITLE = "The Gauntlet";
export const GAUNTLET_PATH = "/sim-gauntlet";
export const gauntletNightPath = (night: number) => `${GAUNTLET_PATH}/night/${night}`;
export const GAUNTLET_LOAD_ERROR = "Could not load The Gauntlet. Try again.";
export const GAUNTLET_POOL_ERROR = "Could not load your pool. Try again.";
export const GAUNTLET_NIGHT_ERROR = "Could not load the night board. Try again.";
export const GAUNTLET_NIGHT_MORE_ERROR = "Could not load more. Try again.";
export const GAUNTLET_PAST_ERROR = "Could not load past Gauntlets. Try again.";
export const GAUNTLET_FREE = "Free";
export const GAUNTLET_ENTER = "Enter The Gauntlet";
export const GAUNTLET_NAME_LABEL = "Team name (optional)";
export const GAUNTLET_NAME_HINT = "Your Team";
export const GAUNTLET_NAME_MAX = 40;
export const GAUNTLET_REVIEW_LINEUP = "Review lineup";
export const GAUNTLET_VIEW_POOL = "Open your pool";
export const GAUNTLET_NIGHT_BOARD = "See the night board";
export const GAUNTLET_LEAVE = "Leave The Gauntlet";
export const GAUNTLET_LEAVE_KEEP = "Stay";
export const GAUNTLET_LEAVE_CONFIRM = "Leave";
export const GAUNTLET_LEAVE_ERROR = "Could not leave. Try again.";
export const GAUNTLET_ENTER_ERROR = "Could not enter. Try again.";
export const GAUNTLET_RANKED_BACK = "Ranked leagues";
export const GAUNTLET_BACK = "Back to The Gauntlet";
export const GAUNTLET_NOT_OPEN = { title: "The Gauntlet is not open yet", subtitle: "Check back soon." };
export const GAUNTLET_NONE = { title: "The Gauntlet opens soon", subtitle: "One free tournament every rank season. Sign-up opens at the start of the season." };
export const GAUNTLET_NIGHT_EMPTY = { title: "No scores yet", subtitle: "Scores show here once the night is played." };
export const GAUNTLET_PAST_EMPTY = "No past Gauntlets yet.";
export const GAUNTLET_PEOPLE_AI = "AI GMs are counted apart from people.";
export const GAUNTLET_LEAVE_BEFORE_DRAW = "Leave The Gauntlet? Your entry is removed. You can enter again until sign-up closes.";
export const GAUNTLET_LEAVE_AFTER_DRAW = "Leave The Gauntlet? An AI GM takes your seat and plays your team from the next night. You will not get a finish.";

const REASONS: Record<string, string> = {
  gauntlet_not_open: "The Gauntlet is not open for sign-up right now.",
  gauntlet_put_off: "The Gauntlet was put off this season because too few people entered.",
  signup_closed: "Sign-up for The Gauntlet has closed.",
  starting_now: "The Gauntlet is about to start. Try again in a minute.",
  gauntlet_finished: "The Gauntlet is finished.",
  night_not_found: "There are three knockout nights: 1, 2 and 3.",
  night_not_ready: "That night is not ready yet. Check back after the earlier night is cut.",
  no_pool: "You are not in a Gauntlet pool.",
  busy: "Busy right now. Try again.",
  gauntlet_unavailable: "The Gauntlet is not available yet.",
};

/** The plain message for an answer that was not ok. */
export function gauntletReasonMessage(reason: string | undefined, message?: string, fallback: string = GAUNTLET_LOAD_ERROR): string {
  const known = reason ? REASONS[reason] : undefined;
  if (known) return known;
  return message && !/^Request failed/.test(message) ? message : fallback;
}

/** True for the answer that hides the feature (tables missing). A 404 is hidden by `isLeaguesOff`. */
export function gauntletUnavailable(res: { ok?: boolean; reason?: string } | null | undefined): boolean {
  return !!res && res.ok === false && res.reason === "gauntlet_unavailable";
}

const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

// ------------------------------------------------------------------------------------------------------ the answer

/**
 * The view of an answer, or null when it is not one: a refusal, an empty `{}` (an unmocked call), an unknown state, or a stage that is
 * missing the parts it always has. Null always means "failed read", never "empty".
 */
export function asGauntlet(res: GauntletStateResponse | null | undefined): Gauntlet | null {
  if (!res || res.ok !== true || typeof res.state !== "string" || !GAUNTLET_STAGES.includes(res.state as GauntletStage)) return null;
  const stage = res.state as GauntletStage;
  if (!res.rules) return null;
  if (stage !== "none" && (!res.times || res.you === undefined)) return null;
  if (stage === "put_off" && !res.put_off) return null;
  return {
    stage,
    season: res.season ?? 0,
    name: res.name || GAUNTLET_TITLE,
    times: res.times ?? null,
    rules: res.rules,
    field: res.field ?? null,
    ladder: res.ladder ?? [],
    champion: res.champion ?? null,
    you: res.you ?? null,
    poolDay: res.schedule?.pool_day ?? 0,
    poolNights: res.schedule?.pool_nights ?? res.rules.pool_nights,
    next: res.next_night ?? null,
    putOff: res.put_off ?? null,
    needsMore: res.needs_more ?? 0,
    message: res.message ?? "",
  };
}

/** When to read again: the next time the stage can change. Null when nothing is due (the shared refresh rule adds its small delay). */
export function gauntletDueAt(res: GauntletStateResponse | null | undefined, nowMs: number): string | null {
  const t = res?.times;
  if (!t) return null;
  const upcoming = [t.closes_at, t.starts_at, t.pool_stage_ends_at, ...t.knockout_at, t.ends_at, res?.next_night?.at ?? ""]
    .map((iso) => ({ iso, at: parseWhen(iso) }))
    .filter((x): x is { iso: string; at: number } => x.at !== null && x.at > nowMs)
    .sort((a, b) => a.at - b.at);
  return upcoming[0]?.iso ?? null;
}

export function youIn(you: GauntletYou | null | undefined): boolean {
  return !!you && you.entered && !you.left;
}

/** Waiting has two halves: the draw has not been made (no pool yet), or the pools are set and the first night has not come. */
export function waitingKind(g: Pick<Gauntlet, "stage" | "you" | "field">): "draw" | "start" | null {
  if (g.stage !== "waiting") return null;
  return g.you?.pool || (g.field && g.field.basis !== "signup") ? "start" : "draw";
}

// ------------------------------------------------------------------------------------------------------ the counts

/** "1,000 teams: 640 people, 360 AI GMs". All people: "1,000 teams, all people". Signup projections start with "About". */
export function fieldLine(field: GauntletField | null | undefined): string {
  if (!field) return "";
  if (field.teams === null || field.ai_gms === null) return plural(field.people, "person entered", "people entered");
  const about = field.projected ? "About " : "";
  const teams = plural(field.teams, "team", "teams");
  if (field.ai_gms === 0) return `${about}${teams}, all people`;
  return `${about}${teams}: ${num(field.people)} ${field.people === 1 ? "person" : "people"}, ${plural(field.ai_gms, "AI GM", "AI GMs")}`;
}

/** "200 teams still in: 150 people, 50 AI GMs" once a cut has counted who is left. */
export function stillInLine(field: GauntletField | null | undefined): string {
  if (!field || field.teams === null || field.ai_gms === null) return "";
  const teams = plural(field.teams, "team", "teams");
  if (field.ai_gms === 0) return `${teams} still in, all people`;
  return `${teams} still in: ${num(field.people)} ${field.people === 1 ? "person" : "people"}, ${plural(field.ai_gms, "AI GM", "AI GMs")}`;
}

/** The count under the ladder: who is still in during the knockout, who took part before it, nothing once a champion stands alone. */
export function headerCount(g: Pick<Gauntlet, "stage" | "field">): string {
  if (g.stage === "finished") return "";
  return g.stage === "knockout" ? stillInLine(g.field) : fieldLine(g.field);
}

/** "150 people, 50 AI GMs" for one step of the ladder, once it has been counted. */
export function stepSplit(step: Pick<GauntletStep, "people" | "ai_gms">): string {
  if (step.people === null || step.ai_gms === null) return "";
  return `${num(step.people)} ${step.people === 1 ? "person" : "people"}, ${plural(step.ai_gms, "AI GM", "AI GMs")}`;
}

export interface LadderPill {
  key: string;
  label: string;
  count: string;
  status: GauntletStep["status"];
  aria: string;
}

/** The ladder of the picture: 1,000 / 200 / 50 / 10 / 1 with their labels. The current step is marked; the rest are quiet. */
export function ladderPills(ladder: GauntletStep[]): LadderPill[] {
  return ladder.map((s) => {
    const split = stepSplit(s);
    const state = s.status === "current" ? "now" : s.status === "done" ? "done" : "later";
    return { key: s.key, label: s.label, count: num(s.teams), status: s.status, aria: `${s.label}, ${plural(s.teams, "team", "teams")}, ${state}${split ? `, ${split}` : ""}` };
  });
}

function currentIndex(ladder: GauntletStep[]): number {
  const i = ladder.findIndex((s) => s.status === "current");
  return i;
}

/** "1,000 entered, 200 go on" (all people), else "1,000 teams, 200 go on". Knockout: the same for the step being played. */
export function gauntletHeadline(g: Pick<Gauntlet, "stage" | "ladder" | "field" | "champion" | "you" | "putOff">): string {
  const { stage } = g;
  if (stage === "none") return GAUNTLET_NONE.title;
  if (stage === "put_off") return "Put off this season";
  if (stage === "signup") return plural(g.field?.people ?? 0, "person entered", "people entered");
  if (stage === "waiting") return waitingKind({ stage, you: g.you, field: g.field }) === "draw" ? "Waiting for the draw" : "The pools are set";
  if (stage === "finished") return g.champion ? `Champion: ${g.champion.name}` : "The Gauntlet is finished";
  const i = currentIndex(g.ladder);
  const cur = g.ladder[i];
  const next = g.ladder[i + 1];
  if (!cur || !next) return stillInLine(g.field) || "The Gauntlet is on";
  const people = g.field?.ai_gms === 0 && i === 0;
  return `${num(cur.teams)} ${people ? "entered" : "teams"}, ${num(next.teams)} go on`;
}

/** The small line over the headline: "Day 10 of 14 . Free" (picture), "Knockout night 2 . Free". */
export function gauntletEyebrow(g: Pick<Gauntlet, "stage" | "poolDay" | "poolNights" | "next" | "ladder">): string {
  const free = GAUNTLET_FREE;
  if (g.stage === "pool_stage") return `Day ${Math.max(1, g.poolDay)} of ${g.poolNights} · ${free}`;
  if (g.stage === "knockout") return `${g.next?.label ?? "Knockout night"} · ${free}`;
  if (g.stage === "signup") return `Sign-up open · ${free}`;
  if (g.stage === "waiting") return `Starting soon · ${free}`;
  if (g.stage === "finished") return `Finished · ${free}`;
  return free;
}

// ------------------------------------------------------------------------------------------------------ times

/** Sign-up lines in the reader's own zone: when it closes and when the pools start. Zone and locale are injectable for tests. */
export function signupTimeLines(times: Pick<GauntletTimes, "closes_at" | "starts_at">, nowMs: number, locale?: string, timeZone?: string): string[] {
  const closes = parseWhen(times.closes_at);
  const lines: string[] = [];
  if (closes !== null) lines.push(closes <= nowMs ? "Sign-up has closed." : `Sign-up closes ${localDayTimeText(times.closes_at, locale, timeZone)}.`);
  if (parseWhen(times.starts_at) !== null) lines.push(`Pools start ${localDayTimeText(times.starts_at, locale, timeZone)}.`);
  return lines;
}

/** "First night Fri, Jan 8 at 8:00 PM EST." for the waiting stage. */
export function firstNightLine(times: Pick<GauntletTimes, "first_night_at">, locale?: string, timeZone?: string): string {
  return parseWhen(times.first_night_at) === null ? "" : `First night ${localDayTimeText(times.first_night_at, locale, timeZone)}.`;
}

/** What the next cut is and when: "Knockout night 2 ends Sat, Jan 23 at 8:00 PM EST". */
export function nextNightLine(next: GauntletNext | null | undefined, locale?: string, timeZone?: string): string {
  if (!next || parseWhen(next.at) === null) return "";
  return `${next.label} · ${localDayTimeText(next.at, locale, timeZone)}`;
}

// ------------------------------------------------------------------------------------------------------ you

/** The one sentence about the reader's own place, for the stages that have one. Empty when there is nothing to say. */
export function youLine(g: Pick<Gauntlet, "stage" | "you">): string {
  const you = g.you;
  if (!you) return "";
  const pr = you.pool_result;
  const pool = you.pool ? `Pool ${you.pool.pool_no}` : "your pool";
  if (g.stage === "signup") return you.entered ? `You are in${you.team_name ? ` as ${you.team_name}` : ""}.` : "";
  if (you.left) return "You left. An AI GM runs your team.";
  if (g.stage === "waiting") return you.pool ? `You are in ${pool} as ${you.team_name ?? you.pool.team_name}.` : you.entered ? `You are in${you.team_name ? ` as ${you.team_name}` : ""}.` : "Sign-up is closed.";
  if (g.stage === "pool_stage") return you.pool ? `You are in ${pool}.` : "You are not in a pool.";
  if (pr) {
    const rank = ordinal(pr.rank);
    return pr.advanced ? `You finished ${rank} in ${pool} and went on.` : `You finished ${rank} in ${pool}, outside the top 2.`;
  }
  return "";
}

/** "5th of 10 in Pool 12", "1st of 2", "14th of 50" for a stored finish. */
export function finishDetail(f: Pick<GauntletFinish, "place" | "of" | "finish" | "pool_no">): string {
  if (f.place === null || f.place === undefined || f.of === null || f.of === undefined) return "";
  const base = `${ordinal(f.place)} of ${num(f.of)}`;
  return f.finish === "pool" && f.pool_no ? `${base} in Pool ${f.pool_no}` : base;
}

/** The headline of the reader's finish: "You won The Gauntlet", "Out on knockout night 2", else the stored label ("Final 10"). */
export function finishTitle(f: Pick<GauntletFinish, "finish" | "label">): string {
  if (f.finish === "champion") return "You won The Gauntlet";
  return f.finish === "night_1" || f.finish === "night_2" ? `Out on ${f.label.charAt(0).toLowerCase()}${f.label.slice(1)}` : f.label;
}

/** The champion as one line. A bot is never "a person": an AI GM champion says so only when the server did (is_person false). */
export function championText(c: { name: string; is_person?: boolean; is_you?: boolean } | null | undefined): string {
  if (!c) return "";
  if (c.is_you) return `${c.name} (you)`;
  return c.is_person === false ? `${c.name} (AI GM)` : c.name;
}

// ------------------------------------------------------------------------------------------------------ the card

export interface GauntletCardView {
  tag: string;
  headline: string;
  lines: string[];
  button: string;
}

/** What the entry card shows: tag, headline, up to two quiet lines and the one main button (it always opens the page). */
export function gauntletCardView(g: Gauntlet, nowMs: number, locale?: string, timeZone?: string): GauntletCardView {
  const headline = gauntletHeadline(g);
  const lines: string[] = [];
  let button = "See details";
  if (g.stage === "signup" && g.times) {
    lines.push(signupTimeLines(g.times, nowMs, locale, timeZone)[0] ?? "");
    button = youIn(g.you) ? "View your entry" : GAUNTLET_ENTER;
  } else if (g.stage === "waiting" && g.times) {
    lines.push(g.you?.entered ? youLine(g) : "Sign-up is closed.", firstNightLine(g.times, locale, timeZone));
    button = g.you?.pool ? GAUNTLET_VIEW_POOL : "See details";
  } else if (g.stage === "pool_stage") {
    lines.push(youLine(g), g.rules.summary);
    button = g.you?.pool && g.you.alive !== false ? GAUNTLET_VIEW_POOL : "Follow along";
  } else if (g.stage === "knockout") {
    lines.push(youIn(g.you) && g.you?.alive ? "You are still in." : youLine(g), nextNightLine(g.next, locale, timeZone));
    button = g.you?.alive ? "See tonight" : "Follow along";
  } else if (g.stage === "finished") {
    lines.push(g.you?.finish ? `${finishTitle(g.you.finish)}${finishDetail(g.you.finish) ? `, ${finishDetail(g.you.finish)}` : ""}` : "", g.champion ? `Champion: ${g.champion.name}` : "");
    button = g.you?.finish ? "See your finish" : "See the results";
  } else if (g.stage === "put_off") {
    lines.push("Too few people entered, so nothing was lost.");
  } else {
    lines.push("Opens soon.");
  }
  return { tag: GAUNTLET_FREE, headline, lines: lines.filter(Boolean), button };
}

// ------------------------------------------------------------------------------------------------------ the page

/** The parts the page draws for a stage. One main button at most: `main` names it. */
export type GauntletMain = "enter" | "lineup" | "pool" | "none";

/** Which one main button the page has. Never more than one; null for the stages with nothing to press. */
export function gauntletMain(g: Pick<Gauntlet, "stage" | "you">): GauntletMain {
  const you = g.you;
  if (g.stage === "signup") return youIn(you) ? "none" : "enter";
  if (g.stage === "waiting") return you?.pool && !you.left ? "pool" : "none";
  if (g.stage === "pool_stage" || g.stage === "knockout") return you?.pool && !you.left && you.alive !== false ? "lineup" : "none";
  return "none";
}

/** Leaving is offered while the reader is in and the Gauntlet is not over. */
export function canLeave(g: Pick<Gauntlet, "stage" | "you">): boolean {
  const you = g.you;
  if (!youIn(you)) return false;
  if (g.stage === "signup" || g.stage === "waiting" || g.stage === "pool_stage") return true;
  return g.stage === "knockout" && you?.alive !== false;
}

/** The confirm sentence: before the draw the entry just goes; after it an AI GM takes the seat. */
export function leavePrompt(g: Pick<Gauntlet, "stage" | "you">): string {
  const drawn = !!g.you?.pool || g.stage === "pool_stage" || g.stage === "knockout";
  return drawn ? GAUNTLET_LEAVE_AFTER_DRAW : GAUNTLET_LEAVE_BEFORE_DRAW;
}

export function putOffText(p: { needed: number; entered: number }): { title: string; body: string } {
  return {
    title: "Put off this season",
    body: `Only ${plural(p.entered, "person", "people")} entered and ${num(p.needed)} are needed. Nobody was put in a pool and nothing was lost. The Gauntlet comes back next season.`,
  };
}

/** "20 needed to start. 8 more to go." while sign-up is under the minimum. Empty once there are enough. */
export function needsMoreLine(g: Pick<Gauntlet, "needsMore" | "rules">): string {
  return g.needsMore > 0 ? `${num(g.rules.min_entrants)} people are needed to start. ${num(g.needsMore)} more to go.` : "";
}

/** The last cut, once there is one: "Pool stage cut: 1,000 teams became 200". Null before any cut. */
export function lastCutLine(g: Pick<Gauntlet, "stage" | "ladder" | "next">): string | null {
  if (g.stage !== "knockout" || !g.next) return null;
  const j = g.next.night - 1;
  const from = g.ladder[j];
  const to = g.ladder[j + 1];
  if (j < 0 || !from || !to) return null;
  return `${j === 0 ? "Pool stage cut" : `Night ${j} cut`}: ${num(from.teams)} teams became ${num(to.teams)}`;
}

/** Which night's board the knockout page asks for: the night being played. Null when no night is current. */
export function tonightNumber(g: Pick<Gauntlet, "stage" | "next">): number | null {
  const n = g.next?.night;
  return g.stage === "knockout" && typeof n === "number" && n >= 1 && n <= 3 ? n : null;
}

/** "You are 37th of 200. The top 50 go on. You are inside the line." for the reader's own row on a night board. */
export function placeAgainstLine(me: Pick<GauntletNightRow, "rank" | "score"> | null | undefined, board: { field?: number; keep?: number; final?: boolean }): string {
  if (!me) return "";
  const field = board.field ?? 0;
  const keep = board.keep ?? 0;
  const head = `You are ${ordinal(me.rank)}${field ? ` of ${num(field)}` : ""}.`;
  if (me.score === null && !board.final) return `${head} Your night has not been scored yet.`;
  if (!keep) return head;
  const out = me.rank - keep;
  const where = out <= 0 ? "You are inside the line." : `You are ${plural(out, "place", "places")} outside the line.`;
  return `${head} The top ${num(keep)} go on. ${where}`;
}

// ------------------------------------------------------------------------------------------------------ the night board

export const NIGHT_PAGE_SIZE = 25;

export const nightRowKey = (r: Pick<GauntletNightRow, "pool_no" | "team_id">) => `${r.pool_no}-${r.team_id}`;

export function nightScoreText(score: number | null | undefined): string {
  return score === null || score === undefined ? "Waiting" : score.toFixed(2);
}

/** The next page to ask for, or null on the last page. */
export function nextNightPage(res: Pick<GauntletNightResponse, "page" | "page_size" | "total">): number | null {
  const page = res.page ?? 1;
  const size = res.page_size ?? NIGHT_PAGE_SIZE;
  return page * size < (res.total ?? 0) ? page + 1 : null;
}

/** Adds a page to what has loaded: a team already shown is not doubled when a page is asked for twice. */
export function mergeNightRows(have: GauntletNightRow[], page: GauntletNightRow[]): GauntletNightRow[] {
  const seen = new Set(have.map(nightRowKey));
  return [...have, ...page.filter((r) => !seen.has(nightRowKey(r)))];
}

/** Your own row on its own at the top when it is not in the rows loaded, so it is always findable. */
export function pinnedNightMe(loaded: GauntletNightRow[], me: GauntletNightRow | null | undefined): GauntletNightRow | null {
  if (!me) return null;
  return loaded.some((r) => nightRowKey(r) === nightRowKey(me)) ? null : me;
}

/** "AI GM . Pool 4, 2nd in pool" or "You . Pool 4, 2nd in pool". People carry no tag; a bot always says AI GM. */
export function nightRowSubtitle(r: Pick<GauntletNightRow, "is_you" | "is_person" | "pool_no" | "pool_rank">): string {
  const who = r.is_you ? "You · " : r.is_person ? "" : "AI GM · ";
  return `${who}Pool ${r.pool_no}, ${ordinal(r.pool_rank)} in pool`;
}

export function nightRowAria(r: GauntletNightRow): string {
  return `${r.rank}. ${r.name}${r.is_you ? " (you)" : r.is_person ? "" : " (AI GM)"}, Pool ${r.pool_no}, ${ordinal(r.pool_rank)} in pool, ${r.score === null ? "not scored yet" : `${r.score.toFixed(2)} points`}`;
}

/** True when the cut line is drawn after this row (the last team that goes on). */
export function cutAfter(row: Pick<GauntletNightRow, "rank">, keep: number | undefined): boolean {
  return !!keep && keep > 0 && row.rank === keep;
}

/** The line on the cut: "Top 50 go on". Final nights add the lowest score that went on. */
export function cutLineText(board: Pick<GauntletNightResponse, "keep" | "final" | "cut_line">): string {
  const keep = board.keep ?? board.cut_line?.after_rank ?? 0;
  const base = `Top ${num(keep)} go on`;
  const score = board.final ? board.cut_line?.score : null;
  return typeof score === "number" ? `${base} · line ${score.toFixed(2)}` : base;
}

/** "Final" or "150 of 200 teams scored so far". */
export function nightStatusLine(board: Pick<GauntletNightResponse, "final" | "played" | "field">): string {
  if (board.final) return "Final. The cut is made.";
  return `${num(board.played ?? 0)} of ${num(board.field ?? 0)} teams scored so far. The order can still change.`;
}

/** "150 people, 50 AI GMs" on a final night, once the cut has counted them. */
export function nightMixLine(board: Pick<GauntletNightResponse, "people" | "ai_gms">): string {
  return board.people === null || board.people === undefined || board.ai_gms === null || board.ai_gms === undefined ? "" : stepSplit({ people: board.people, ai_gms: board.ai_gms });
}

/** A board answer that has what the page needs. A `{}` or a refusal is not a board. */
export function asNightBoard(res: GauntletNightResponse | null | undefined): (GauntletNightResponse & { items: GauntletNightRow[] }) | null {
  if (!res || res.ok !== true || !Array.isArray(res.items) || typeof res.night !== "number") return null;
  return res as GauntletNightResponse & { items: GauntletNightRow[] };
}

/** The night number from a route segment: 1, 2 or 3, else null. */
export function parseNight(raw: string | number | null | undefined): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 3 ? n : null;
}

// ------------------------------------------------------------------------------------------------------ past Gauntlets

export function asPast(res: GauntletResultsResponse | null | undefined): GauntletPast[] | null {
  return res && res.ok === true && Array.isArray(res.results) ? res.results : null;
}

/** "Finished Sun, Jan 24, 2027" in the reader's zone. */
export function pastDate(iso: string | null | undefined, locale?: string, timeZone?: string): string {
  const at = parseWhen(iso);
  return at === null ? "" : `Finished ${new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(at))}`;
}

/** The field of a past Gauntlet: "1,000 teams: 640 people, 360 AI GMs". */
export function pastFieldLine(p: Pick<GauntletPast, "people_entered" | "teams">): string {
  if (p.teams === null) return plural(p.people_entered, "person entered", "people entered");
  return fieldLine({ people: p.people_entered, ai_gms: Math.max(0, p.teams - p.people_entered), teams: p.teams, pools: null, projected: false, people_entered: p.people_entered, basis: "draw", counted_at: null });
}

/** The reader's finish in a past Gauntlet: "Final 10, 3rd of 10" or "You did not play". */
export function pastYouLine(p: Pick<GauntletPast, "you">): string {
  if (!p.you) return "You did not play";
  const d = finishDetail(p.you);
  return `${finishTitle(p.you)}${d ? `, ${d}` : ""}`;
}

export function pastAria(p: GauntletPast): string {
  return [p.name, pastDate(p.finished_at), pastFieldLine(p), p.champion ? `Champion ${championText(p.champion)}` : "", pastYouLine(p)].filter(Boolean).join(", ");
}

// ------------------------------------------------------------------------------------------------------ actions

export type GauntletEnterOutcome =
  | { kind: "entered"; teamName: string }
  | { kind: "off" }
  /** `reload` is true when the stage on screen is out of date (sign-up closed, put off): read it again. */
  | { kind: "error"; message: string; reload: boolean };

const STALE = new Set(["signup_closed", "gauntlet_put_off", "gauntlet_not_open"]);

/** Enter with a team name. Safe to repeat (a double tap answers the same entry). */
export async function enterGauntlet(deps: { teamName: string; enter: (teamName: string) => Promise<GauntletEnterResponse> }): Promise<GauntletEnterOutcome> {
  try {
    const res = await deps.enter(deps.teamName.trim().replace(/\s+/g, " ").slice(0, GAUNTLET_NAME_MAX));
    if (res.ok && res.entered) return { kind: "entered", teamName: res.team_name ?? "" };
    if (gauntletUnavailable(res)) return { kind: "off" };
    return { kind: "error", message: gauntletReasonMessage(res.reason, res.message, GAUNTLET_ENTER_ERROR), reload: STALE.has(res.reason) };
  } catch (e) {
    return isLeaguesOff(e) ? { kind: "off" } : { kind: "error", message: simErrorText(e, GAUNTLET_ENTER_ERROR), reload: false };
  }
}

export type GauntletLeaveOutcome = { kind: "left"; changed: boolean } | { kind: "off" } | { kind: "error"; message: string };

/** Leave. Safe to repeat: leaving when not in is `ok` with `changed: false`. */
export async function leaveGauntlet(deps: { leave: () => Promise<GauntletLeaveResponse> }): Promise<GauntletLeaveOutcome> {
  try {
    const res = await deps.leave();
    if (res.ok && res.left) return { kind: "left", changed: !!res.changed };
    if (gauntletUnavailable(res)) return { kind: "off" };
    return { kind: "error", message: gauntletReasonMessage(res.reason, res.message, GAUNTLET_LEAVE_ERROR) };
  } catch (e) {
    return isLeaguesOff(e) ? { kind: "off" } : { kind: "error", message: simErrorText(e, GAUNTLET_LEAVE_ERROR) };
  }
}

// ------------------------------------------------------------------------------------------------------ a pool's league page

/** The pool stage is the engine's nights 1 to 14; its weeks 15 to 17 are knockout nights 1 to 3. */
export const GAUNTLET_POOL_NIGHTS = 14;

export function isGauntletPool(league: { kind?: string } | null | undefined): boolean {
  return league?.kind === "gauntlet";
}

/** The knockout night a pool's week stands for (1 to 3), or null while the pool stage runs. */
export function poolKnockoutNight(day: Pick<LeagueDayResponse, "league">): number | null {
  const night = day.league.week - GAUNTLET_POOL_NIGHTS;
  return day.league.phase === "knockout" && night >= 1 ? Math.min(3, night) : null;
}

/** The chips on a pool's page: where it is, and your place in the pool table. */
export function poolChipLines(day: LeagueDayResponse): string[] {
  const night = poolKnockoutNight(day);
  const rec = day.you.record;
  const where = day.league.phase === "complete" ? "Pool closed" : night ? `Knockout night ${night}` : `Night ${Math.min(GAUNTLET_POOL_NIGHTS, day.league.day)} of ${GAUNTLET_POOL_NIGHTS}`;
  return [where, rec ? `${ordinal(rec.rank)} in pool, ${recordText(rec)}` : ""].filter(Boolean);
}

/** The small title of the tonight card on a pool's page. */
export function poolTonightTitle(day: LeagueDayResponse): string {
  const night = poolKnockoutNight(day);
  return night ? `Tonight, knockout night ${night}` : `Tonight, night ${Math.min(GAUNTLET_POOL_NIGHTS, day.league.day)}`;
}
