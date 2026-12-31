// Twin file: web-next/src/lib/simFriendWaivers.ts and mobile/src/lib/simFriendWaivers.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend leagues, the waiver rule the commissioner picks before the draft: worst record first (the default), a rolling order, or
// bidding with a season budget. Pure, no React. Backend: modules/sim/friend_rules.py, game_wire.py and league_views.py (docs/fantasy-sim-api.md,
// "Waiver rules"). A league on the default rule sends none of the `wire` and `bid` fields, so nothing here draws anything for it.
import { ordinal, type LeaguePlayer } from "./simLeagues.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type WaiverMode = "worst" | "rolling" | "bidding";

export interface WaiverChoice {
  id: WaiverMode;
  text: string;
  detail: string;
}

/** `rules.waiver` on a lobby view. */
export interface LobbyWaiver {
  current: WaiverMode;
  budget: number | null;
  text: string;
  editable: boolean;
  choices: WaiverChoice[];
  budgets: number[];
}

/** `friend.rules.waiver` on a started league: the same rule, fixed. */
export interface LeagueWaiver {
  current: WaiverMode;
  budget: number | null;
  text: string;
  locked: boolean;
}

/** `wire` on the lineup and free-agent answers of a league that does not play the default: your own place or your own money, never anybody else's. */
export type LeagueWire =
  | { mode: "rolling"; place: number; of: number; text: string }
  | { mode: "bidding"; budget_total: number; budget_left: number; text: string };

/** One waiver add in the league's list; `bid` is the winning bid, in a bidding league only. */
export interface WaiverLogItem {
  week: number;
  team_id: string;
  team_name: string;
  is_you: boolean;
  add: LeaguePlayer;
  drop: LeaguePlayer | null;
  bid?: number;
}

/** What happened to one of YOUR claims in the last game. */
export interface WaiverNightClaim {
  add: LeaguePlayer;
  drop: LeaguePlayer | null;
  ok: boolean;
  text: string;
  bid?: number;
}

/** GET /leagues/{id}/transactions. */
export interface WaiverLog {
  ok: boolean;
  reason?: string;
  message?: string;
  week: number;
  mode: WaiverMode;
  you: LeagueWire | null;
  last_night: { week: number; claims: WaiverNightClaim[] };
  items: WaiverLogItem[];
}

export interface WaiverBody {
  waiver_mode?: WaiverMode;
  waiver_budget?: number;
}

// ------------------------------------------------------------------------------------------------------------ words

export const WAIVER_LABEL = "Waiver rule";
export const WAIVER_BUDGET_LABEL = "Season budget";
export const WAIVER_BUDGET_NOTE = "Budget is not money. It only buys waiver claims in this league.";
export const WAIVER_LOG_TITLE = "Waiver adds";
export const WAIVER_LOG_EMPTY = "Nobody has added a player off waivers yet.";
export const WAIVER_NIGHT_TITLE = "Your claims last game";
export const BID_LABEL = "Your bid";
/** Under the bid: what is left to spend, then how bids work. */
export function bidHint(max: number): string {
  return `You have ${max} left. The highest bid wins and pays its bid. Nobody sees your bid. 0 is allowed.`;
}
export const BID_STEP = 5;

// ----------------------------------------------------------------------------------------------------------- reading

/** The waiver pick as the lobby editor first shows it. */
export function waiverStart(rules: { waiver?: LobbyWaiver } | undefined): { mode: WaiverMode; budget: number } {
  const w = rules?.waiver;
  return { mode: w?.current ?? "worst", budget: w?.budget ?? w?.budgets?.[0] ?? 100 };
}

/** The short word on a pill; the sentence under the pills says the rest. */
export function waiverPillLabel(id: WaiverMode): string {
  return id === "worst" ? "Worst first" : id === "rolling" ? "Rolling" : "Bidding (FAAB)";
}

/** What the picked mode says about itself, under the pills. */
export function waiverDetail(w: LobbyWaiver | undefined, mode: WaiverMode): string {
  return w?.choices.find((c) => c.id === mode)?.detail ?? "";
}

/** Only what changed. A budget goes only with bidding. */
export function waiverBody(w: LobbyWaiver | undefined, picked: { mode: WaiverMode; budget: number }): WaiverBody {
  if (!w) return {};
  const body: WaiverBody = {};
  if (picked.mode !== w.current) body.waiver_mode = picked.mode;
  if (picked.mode === "bidding" && (picked.mode !== w.current || picked.budget !== w.budget)) body.waiver_budget = picked.budget;
  return body;
}

/** Your money or your place, as one short line ("Budget: 12 of 100 left", "3rd in the claim order"). Empty on the default rule. */
export function wireLine(wire: LeagueWire | null | undefined): string {
  if (!wire) return "";
  if (wire.mode === "bidding") return `Budget: ${wire.budget_left} of ${wire.budget_total} left`;
  return wire.place > 0 ? `${ordinal(wire.place)} in the claim order` : "";
}

/** The most a bid can be: what is left. Null when the league does not bid. */
export function bidMax(wire: LeagueWire | null | undefined): number | null {
  return wire && wire.mode === "bidding" ? Math.max(0, wire.budget_left) : null;
}

export function bidTooHigh(max: number): string {
  return `You have ${max} left, so a bid can be ${max} at most.`;
}

/** What a typed bid means: a whole number from 0 to `max`. Anything typed above it is held at `max` and the message says why. Empty is not a bid yet. */
export function bidFrom(raw: string, max: number): { value: number | null; text: string; message: string } {
  const digits = raw.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
  if (digits === "") return { value: null, text: "", message: raw.trim() === "" ? "" : "Put in a whole number. 0 is allowed." };
  const n = Number(digits);
  if (n > max) return { value: max, text: String(max), message: bidTooHigh(max) };
  return { value: n, text: digits, message: "" };
}

/** One tap of the stepper, kept inside 0 and `max`. */
export function bidStep(value: number | null, step: 1 | -1, max: number): number {
  const base = value ?? 0;
  const next = step === 1 ? Math.floor(base / BID_STEP) * BID_STEP + BID_STEP : Math.ceil(base / BID_STEP) * BID_STEP - BID_STEP;
  return Math.min(max, Math.max(0, next));
}

const CHOICES = ["First", "Second", "Third", "Fourth", "Fifth"];

/** Claims settle in the order they were added: "First choice", "Second choice". Only said when there is more than one. */
export function choiceLabel(index: number, count: number): string {
  if (count < 2) return "";
  return `${CHOICES[index] ?? ordinal(index + 1)} choice`;
}

/** Under a pending claim: its place in your own list, its bid, and who goes if it wins. Only the drop on the default rule. */
export function claimSubtitle(c: { drop: { name: string } | null; bid?: number }, index: number, count: number, wire: LeagueWire | null | undefined): string {
  const drop = c.drop ? `Drops ${c.drop.name}` : "Nobody dropped";
  if (!wire) return drop;
  return [choiceLabel(index, count), c.bid === undefined ? "" : `Bid ${c.bid}`, drop].filter(Boolean).join(" · ");
}

/** The line over your pending claims: what you have left, or your place in the order. */
export function claimsStanding(wire: LeagueWire | null | undefined): string {
  return wireLine(wire);
}

/** Pending bids that add up to more than you have left: they are settled in your own order and the last ones may not go through. */
export function overCommitted(claims: { bid?: number }[], wire: LeagueWire | null | undefined): boolean {
  const max = bidMax(wire);
  return max !== null && claims.reduce((sum, c) => sum + (c.bid ?? 0), 0) > max;
}

export const OVER_COMMITTED_NOTE = "Your bids add up to more than you have left. They settle in the order you added them.";

/** Under the player added: who got him, when, and who went with him. */
export function logDetail(item: WaiverLogItem): string {
  return `${item.team_name} · Week ${item.week}${item.drop ? ` · Dropped ${item.drop.name}` : ""}`;
}

/** The winning bid, on the right of the line. Empty on a rule without bids. */
export function logBid(item: WaiverLogItem): string {
  return item.bid === undefined ? "" : `Bid ${item.bid}`;
}

export function nightTag(c: WaiverNightClaim): string {
  return c.ok ? "Won" : "Lost";
}

export function nightDetail(c: WaiverNightClaim): string {
  return [c.ok ? "" : c.text, c.bid === undefined ? "" : `Bid ${c.bid}`].filter(Boolean).join(" · ");
}

/** The adds shown first, and how many more a "Show more" holds. */
export const LOG_SHOWN = 5;

export function logShown<T>(items: T[], all: boolean): { shown: T[]; hidden: number } {
  return all ? { shown: items, hidden: 0 } : { shown: items.slice(0, LOG_SHOWN), hidden: Math.max(0, items.length - LOG_SHOWN) };
}
