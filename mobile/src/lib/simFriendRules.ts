// Twin file: web-next/src/lib/simFriendRules.ts and mobile/src/lib/simFriendRules.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend leagues, the rules fixed at the draft and the seats a started league can hand to someone new: playoff teams and
// draft order in the lobby's settings, and taking an open team with the league code. Pure, no React. Backend: modules/sim/friend_rules.py
// and friend_commissioner.take_open_seat (docs/fantasy-sim-api.md). With the server flag off none of it is sent and nothing is drawn.

import type { FriendSettingsView, FriendValue } from "./simFriendLeague.ts";
import type { SimGlyphName } from "./simGame.ts";
import type { DraftChoiceBody, DraftPlan } from "./simLeagueDraft.ts";
import type { LeagueWaiver, LobbyWaiver, WaiverBody, WaiverMode } from "./simFriendWaivers.ts";
import { waiverBody } from "./simFriendWaivers.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type DraftOrderMode = "lot" | "set";

/** The commissioner's on or off switches (modules/sim/friend_rules.py). `free_pickups` is only in a real NFL league, `autosub` only in a simulated one (the server sends the switch only where it applies; a real league never lists it). */
export type RuleSwitchKey = "ai_takeover" | "best_lineup" | "ai_team_trades" | "autosub" | "free_pickups";
export const RULE_SWITCH_KEYS: RuleSwitchKey[] = ["ai_takeover", "best_lineup", "ai_team_trades", "autosub", "free_pickups"];

/** One switch as the server sends it: its own label and words, so a page never writes them. `editable` and `choices` come only to the commissioner who can change it. */
export interface RuleSwitch {
  label: string;
  current: boolean;
  text: string;
  editable?: boolean;
  choices?: { id: boolean; text: string }[];
}

export type RuleSwitches = Partial<Record<RuleSwitchKey, RuleSwitch>>;

/** `rules` on a lobby view. */
export type LobbyRules = {
  playoff_teams: { current: number; text: string; editable: boolean; choices: { id: number; text: string }[] };
  draft_order: { current: DraftOrderMode; text: string; order: string[]; editable: boolean; choices: { id: DraftOrderMode; text: string }[] };
  /** Only when the server has trades between people on. */
  trade_deadline?: { current: number | string; text: string; editable: boolean; choices: { id: number | string; text: string }[] };
  trade_review?: { current: string; text: string; editable: boolean; choices: { id: string; text: string }[] };
  waiver?: LobbyWaiver;
  /** The draft choice, always (automatic when none was made). Missing only from a server that does not know it. */
  draft?: DraftPlan;
  locked: boolean;
} & RuleSwitches;

/** `friend.rules` on a started league: the same two rules, fixed. */
export type LeagueRules = {
  playoff_teams: { current: number; text: string; locked: boolean };
  draft_order: { current: DraftOrderMode; text: string; locked: boolean };
  trade_deadline?: { current: number | string; text: string; locked: boolean };
  trade_review?: { current: string; text: string; locked: boolean };
  waiver?: LeagueWaiver;
} & RuleSwitches;

export interface LobbyOpenSeat {
  team_id: string;
  team_name: string;
}

export interface LobbyRulesBody extends WaiverBody, Partial<Record<RuleSwitchKey, boolean>> {
  playoff_teams?: number;
  draft_order?: { mode: "lot" } | { mode: "set"; order: string[] };
  trade_deadline?: number | string;
  trade_review?: string;
  draft?: DraftChoiceBody;
}

/** What a started lobby's view adds for somebody with the code. */
export interface LobbySeatExtras {
  open_seats?: LobbyOpenSeat[];
  seats_open?: number;
  removed?: boolean;
}

export interface RefMember {
  team_name: string;
  ref?: string;
}

// ------------------------------------------------------------------------------------------------------------ words

export const RULES_PLAYOFF_LABEL = "Playoff teams";
export const RULES_ORDER_LABEL = "Draft order";
export const RULES_DRAFT_LABEL = "Draft";
export const RULES_DEADLINE_LABEL = "Trade deadline";
export const RULES_REVIEW_LABEL = "Trade review";
export const RULES_WAIVER_LABEL = "Waiver rule";
export const RULES_ORDER_LOT = "By lot";
export const RULES_ORDER_SET = "Set the order";
export const RULES_ORDER_LOT_NOTE = "The order is drawn by lot when the league starts.";
export const RULES_ORDER_SET_NOTE = "First pick is at the top. People who join later go behind, drawn by lot.";
export const RULES_AFTER_TEAMS = "Save the number of teams first. Then you can pick how many make the playoffs.";
export const RULES_LOCKED_NOTE = "The playoff field and the draft order are fixed once the draft starts.";
export const SEATS_TITLE = "Teams you can take";
export const SEATS_NOTE = "You take the team as it stands: its players, its record and its name.";
export const SEATS_TAKE_LABEL = "Take this team";
export const SEATS_PICK_FIRST = "Pick a team first.";
export const SEATS_NONE_TITLE = "No open teams";
export const SEATS_NONE_BODY = "This league has started and every team has a manager. Ask the commissioner to open one.";
export const SEATS_REMOVED_TITLE = "You were removed from this league";
export const SEATS_REMOVED_BODY = "The commissioner can invite you back.";

const SEAT_REASONS: Record<string, string> = {
  seat_taken: "Someone else took that team first. Pick another.",
  no_open_seats: "This league has no open teams.",
  removed_from_league: "You were removed from this league. The commissioner can invite you back.",
  lobby_full: "That league is full.",
  lobby_started: "This league has already started.",
};

/** A plain sentence for a refused seat. The server's own message wins when it sent one. */
export function seatReasonMessage(reason: string, message?: string): string {
  if (message && !/^Request failed/.test(message)) return message;
  return SEAT_REASONS[reason] ?? "Could not take that team. Try again.";
}

// ----------------------------------------------------------------------------------------------------------- reading

/** The two rules as lines, for the settings summary (members see both). Empty when the server sent none. */
export function ruleLines(rules: Pick<LobbyRules, "playoff_teams" | "draft_order" | "trade_deadline" | "trade_review" | "waiver" | "draft"> & RuleSwitches | LeagueRules | null | undefined, members?: RefMember[]): { key: string; label: string; text: string }[] {
  if (!rules) return [];
  const order = rules.draft_order;
  const names = "order" in order ? orderNames(order.order, members) : [];
  const orderText = order.current === "set" && names.length ? `${order.text}: ${names.join(", ")}` : order.text;
  const lines = [
    { key: "playoff_teams", label: RULES_PLAYOFF_LABEL, text: rules.playoff_teams.text },
    { key: "draft_order", label: RULES_ORDER_LABEL, text: orderText },
  ];
  const draft = "draft" in rules ? rules.draft : undefined;
  if (draft && draft.type === "live") lines.push({ key: "draft", label: RULES_DRAFT_LABEL, text: draft.text });  // the lobby leaves this and the order line to its draft card
  if (rules.trade_deadline) lines.push({ key: "trade_deadline", label: RULES_DEADLINE_LABEL, text: rules.trade_deadline.text });
  if (rules.trade_review) lines.push({ key: "trade_review", label: RULES_REVIEW_LABEL, text: rules.trade_review.text });
  if (rules.waiver) lines.push({ key: "waiver", label: RULES_WAIVER_LABEL, text: rules.waiver.text });
  for (const key of RULE_SWITCH_KEYS) {
    const sw = (rules as RuleSwitches)[key];
    if (sw) lines.push({ key, label: sw.label, text: sw.text });
  }
  return lines;
}

// ------------------------------------------------------------------------------------- the short rows (glyph, name, value)

/** One setting as a row: a glyph, a short name, a short value, and the server's full sentence for when the row is opened. */
export interface RuleRow {
  key: string;
  glyph: SimGlyphName;
  label: string;
  value: string;
  /** The server's own words. Empty when the value already says all of it (then the row has nothing to open). */
  detail: string;
}

const RULE_ROW_LABEL: Record<string, string> = {
  playoff_teams: "Playoffs",
  draft_order: "Order",
  trade_deadline: "Trade deadline",
  trade_review: "Trade review",
  waiver: "Waivers",
  ai_takeover: "AI cover",
  best_lineup: "Best lineup",
  ai_team_trades: "AI GM trades",
  free_pickups: "Free pickups",
};

const RULE_ROW_GLYPH: Record<string, SimGlyphName> = {
  playoff_teams: "trophy",
  draft_order: "shuffle",
  trade_deadline: "gavel",
  trade_review: "shield",
  waiver: "waiver",
  ai_takeover: "helmet",
  best_lineup: "bench",
  ai_team_trades: "trade",
  free_pickups: "trade",
};

/** The short value of one rule from what the server sent (its current id). An id this build does not know shows the server's own text. */
export function ruleShortValue(key: string, current: unknown, text: string): string {
  switch (key) {
    case "playoff_teams":
      return typeof current === "number" ? `${current} team${current === 1 ? "" : "s"}` : text;
    case "trade_deadline":
      return current === "none" ? "No deadline" : typeof current === "number" ? `After week ${current}` : text;
    case "trade_review":
      return current === "none" ? "No review" : current === "commissioner" ? "Commissioner" : text;
    case "waiver":
      return current === "worst" ? "Worst record first" : current === "rolling" ? "Rolling order" : current === "bidding" ? "Bidding (FAAB)" : text;
    case "draft_order":
      return current === "lot" ? "Drawn by lot" : current === "set" ? "Set by the commissioner" : text;
    case "ai_takeover":
    case "best_lineup":
    case "ai_team_trades":
    case "free_pickups":
      return typeof current === "boolean" ? (current ? "On" : "Off") : text;
    default:
      return text;
  }
}

/** The rules as short rows, in the order of `ruleLines`. `skip` leaves out rules another card shows (the lobby's draft card owns "draft" and "draft_order"). */
export function friendRuleRows(
  rules: Parameters<typeof ruleLines>[0],
  members?: RefMember[],
  skip: string[] = [],
): RuleRow[] {
  const bag = (rules ?? {}) as unknown as Record<string, { current?: unknown } | undefined>;
  return ruleLines(rules, members)
    .filter((line) => !skip.includes(line.key))
    .map((line) => {
      const value = ruleShortValue(line.key, bag[line.key]?.current, line.text);
      return {
        key: line.key,
        glyph: RULE_ROW_GLYPH[line.key] ?? "settings",
        label: RULE_ROW_LABEL[line.key] ?? line.label,
        value,
        detail: value === line.text ? "" : line.text,
      };
    });
}

/** Who picks first, said short: "Drawn by lot", or the people in order when the commissioner set it. */
export function draftOrderShort(order: { current: DraftOrderMode; text: string; order?: string[] } | undefined, members?: RefMember[]): { value: string; detail: string } {
  if (!order) return { value: "", detail: "" };
  const names = order.current === "set" ? orderNames(order.order ?? [], members) : [];
  const value = names.length ? names.join(", ") : ruleShortValue("draft_order", order.current, order.text);
  return { value, detail: value === order.text ? "" : names.length ? `${order.text}: ${names.join(", ")}` : order.text };
}

const SETTING_MAIN: string[] = ["teams", "week_hours", "scoring"];
const SETTING_LABEL: Record<string, string> = { week_hours: "Week" };
const SETTING_GLYPH: Record<string, SimGlyphName> = { teams: "people", week_hours: "calendar", scoring: "scoring", te_premium: "scoring", bench: "bench", tiebreaker: "trophy", difficulty: "helmet" };
const SCORING_SHORT: Record<string, string> = { ppr: "PPR", half: "Half PPR", std: "Standard" };

/** The short value of one league setting from its current id; anything this build does not know shows the server's own text. */
export function settingShortValue(key: string, current: FriendValue | undefined, text: string): string {
  if (current === undefined) return text;
  switch (key) {
    case "teams":
      return typeof current === "number" ? String(current) : text;
    case "week_hours":
      return typeof current === "number" ? `${current} hours` : text;
    case "scoring":
      return typeof current === "string" && SCORING_SHORT[current] ? SCORING_SHORT[current] : text;
    case "bench":
      return typeof current === "number" ? `${current} spots` : text;
    case "te_premium":
      return typeof current === "number" ? (current === 0 ? "None" : `+${current} a catch`) : text;
    default:
      return typeof current === "boolean" ? (current ? "On" : "Off") : text;
  }
}

/** The league's settings as rows: the three you read first (teams, week, scoring) and everything else, same row shape as the rules. */
export function friendSettingRows(view: Pick<FriendSettingsView, "items" | "current">): { main: RuleRow[]; rest: RuleRow[] } {
  const rows = view.items.map((item): RuleRow => {
    const value = settingShortValue(item.key, view.current?.[item.key], item.text);
    return { key: item.key, glyph: SETTING_GLYPH[item.key] ?? "settings", label: SETTING_LABEL[item.key] ?? item.label, value, detail: value === item.text ? "" : item.text };
  });
  const main = SETTING_MAIN.flatMap((key) => rows.filter((r) => r.key === key));
  return { main, rest: rows.filter((r) => !SETTING_MAIN.includes(r.key)) };
}

/** The switches the server sent, in a fixed order (free pickups only exist in a real league, so they are simply missing elsewhere). */
export function switchList(rules: RuleSwitches | null | undefined): { key: RuleSwitchKey; sw: RuleSwitch }[] {
  return RULE_SWITCH_KEYS.flatMap((key) => (rules?.[key] ? [{ key, sw: rules[key] as RuleSwitch }] : []));
}

/** What each switch is now, as the editor first shows it. */
export function switchesStart(rules: RuleSwitches | null | undefined): Partial<Record<RuleSwitchKey, boolean>> {
  return Object.fromEntries(switchList(rules).map(({ key, sw }) => [key, sw.current]));
}

/** Only the switches that changed. */
export function switchesBody(rules: RuleSwitches | null | undefined, picked: Partial<Record<RuleSwitchKey, boolean>>): Partial<Record<RuleSwitchKey, boolean>> {
  const body: Partial<Record<RuleSwitchKey, boolean>> = {};
  for (const { key, sw } of switchList(rules)) {
    const want = picked[key];
    if (want !== undefined && want !== sw.current) body[key] = want;
  }
  return body;
}

function orderNames(order: string[], members?: RefMember[]): string[] {
  const byRef = new Map((members ?? []).filter((m) => m.ref).map((m) => [m.ref as string, m.team_name]));
  return order.map((r) => byRef.get(r)).filter((n): n is string => Boolean(n));
}

/** The order the editor starts with: the saved order first (people who are still in), then everybody else in lobby order. */
export function draftOrderStart(rules: Pick<LobbyRules, "draft_order"> | undefined, members: RefMember[]): string[] {
  const refs = members.map((m) => m.ref).filter((r): r is string => Boolean(r));
  const saved = rules?.draft_order.current === "set" ? rules.draft_order.order.filter((r) => refs.includes(r)) : [];
  return [...saved, ...refs.filter((r) => !saved.includes(r))];
}

/** One step up (-1) or down (+1). Moving off either end changes nothing. */
export function moveRef(order: string[], index: number, step: -1 | 1): string[] {
  const to = index + step;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return order;
  const next = [...order];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function refName(ref: string, members: RefMember[]): string {
  return members.find((m) => m.ref === ref)?.team_name ?? "A manager";
}

/** The draft order, only when it changed. */
export function draftOrderBody(rules: Pick<LobbyRules, "draft_order"> | undefined, members: RefMember[], mode: DraftOrderMode, order: string[]): Pick<LobbyRulesBody, "draft_order"> {
  if (!rules) return {};
  const start = draftOrderStart(rules, members);
  if (mode === "set") {
    const same = rules.draft_order.current === "set" && order.length === start.length && order.every((r, i) => r === start[i]);
    return same ? {} : { draft_order: { mode: "set", order } };
  }
  return rules.draft_order.current !== "lot" ? { draft_order: { mode: "lot" } } : {};
}

/** Only what changed. A new team count in the same save means the playoff pick is left alone (the server resets it if it no longer fits). */
export function rulesBody(
  rules: LobbyRules | undefined,
  members: RefMember[],
  picked: { playoff: number; mode?: DraftOrderMode; order?: string[]; deadline?: number | string; review?: string; waiver?: { mode: WaiverMode; budget: number }; switches?: Partial<Record<RuleSwitchKey, boolean>> },
  teamsChanged: boolean,
): LobbyRulesBody {
  const body: LobbyRulesBody = {};
  if (!rules) return body;
  if (!teamsChanged && picked.playoff !== rules.playoff_teams.current) body.playoff_teams = picked.playoff;
  if (picked.mode !== undefined) Object.assign(body, draftOrderBody(rules, members, picked.mode, picked.order ?? []));  // the draft card's sheet sends this, not the settings editor
  if (rules.trade_deadline && picked.deadline !== undefined && picked.deadline !== rules.trade_deadline.current) body.trade_deadline = picked.deadline;
  if (rules.trade_review && picked.review !== undefined && picked.review !== rules.trade_review.current) body.trade_review = picked.review;
  if (picked.waiver) Object.assign(body, waiverBody(rules.waiver, picked.waiver));
  if (picked.switches) Object.assign(body, switchesBody(rules, picked.switches));
  return body;
}

// ------------------------------------------------------------------------------------------------- an open seat to take

export type VisitorSeatStage = "seats" | "removed" | "closed";

/**
 * Somebody with the code of a league that has started and who is not in it: which teams they can take, a plain "you were removed", or
 * no open team. Null for everyone else (a member, or a lobby that has not started).
 */
export function visitorSeatStage(lobby: { started: boolean; is_member: boolean; settings?: unknown } & LobbySeatExtras): VisitorSeatStage | null {
  if (!lobby.started || lobby.is_member || !lobby.settings) return null;
  if (lobby.removed) return "removed";
  return (lobby.open_seats?.length ?? 0) > 0 ? "seats" : "closed";
}

/** The team picked first: the only open one when there is just one, else none (they choose). */
export function seatStart(seats: LobbyOpenSeat[]): string | null {
  return seats.length === 1 ? seats[0].team_id : null;
}

export function seatJoinBody(teamId: string): { seat: string } {
  return { seat: teamId };
}
