// Twin file: web-next/src/lib/leagueSlots.ts and mobile/src/lib/leagueSlots.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Which league spots a plan has and what uses them. Pure logic and copy (no React, no network). The cap is the server's
// (GET /v1/me league_cap); the rows are the account's saved_leagues rows INCLUDING archived ones, because an archived league
// still holds a spot (modules/saved_leagues.py). Whatever the count says is used is listed here by name.

/** Caps at or above this are the server's "no limit" guard value, not a number to show. */
const NO_LIMIT_FROM = 1000;

export interface SlotLeague {
  league_id: string;
  league_name: string | null;
  archived: boolean;
}

export type LeagueSlots =
  /** The plan or the count could not be read: claim nothing, block nothing. */
  | { kind: "unknown" }
  /** At least one spot is free (`left` is null when the plan has no limit). */
  | { kind: "open"; cap: number | null; used: number; left: number | null; leagues: SlotLeague[]; isPro: boolean }
  /** Every spot is used. */
  | { kind: "full"; cap: number; used: number; leagues: SlotLeague[]; isPro: boolean };

export function leagueSlots(input: {
  cap: number | null | undefined;
  /** true / false once the plan is known, null while it is not (see lib/plan.ts isProOrNull). */
  isPro: boolean | null;
  /** All saved rows, archived included; null when they could not be read. */
  rows: ReadonlyArray<SlotLeague> | null | undefined;
}): LeagueSlots {
  const { cap, isPro, rows } = input;
  if (isPro === null || !rows || typeof cap !== "number" || !Number.isFinite(cap) || cap < 1) return { kind: "unknown" };
  const leagues = [...rows];
  if (cap >= NO_LIMIT_FROM) return { kind: "open", cap: null, used: leagues.length, left: null, leagues, isPro };
  if (leagues.length >= cap) return { kind: "full", cap, used: leagues.length, leagues, isPro };
  return { kind: "open", cap, used: leagues.length, left: cap - leagues.length, leagues, isPro };
}

/** The league's name, or a plain stand-in when the row has none (a blank name must never hide a league that uses a spot). */
export function slotLeagueName(league: Pick<SlotLeague, "league_name">): string {
  return (league.league_name ?? "").trim() || "Unnamed league";
}

/** "Stinkus" or "Stinkus (archived)". */
export function slotLeagueLabel(league: SlotLeague): string {
  return league.archived ? `${slotLeagueName(league)} (archived)` : slotLeagueName(league);
}

export function slotIds(slots: LeagueSlots): Set<string> {
  return new Set(slots.kind === "unknown" ? [] : slots.leagues.map((l) => l.league_id));
}

/** How many leagues the person may pick in this step: all spots used, or one spot left, means exactly one; null means no limit. */
export function pickLimit(slots: LeagueSlots): number | null {
  if (slots.kind === "full") return 1;
  if (slots.kind === "open" && slots.left !== null) return Math.max(1, slots.left);
  return null;
}

/** "Pick 1" / "Pick up to 2": shown above the list when the plan limits the pick. Nothing when there is no limit or it is unknown. */
export function pickHint(slots: LeagueSlots): string | null {
  const limit = pickLimit(slots);
  if (limit === null) return null;
  return limit === 1 ? "Pick 1" : `Pick up to ${limit}`;
}

/** A pick beyond the limit moves the choice (the oldest pick drops) instead of failing later at the server. */
export function togglePick(selected: ReadonlyArray<string>, id: string, limit: number | null): string[] {
  if (selected.includes(id)) return selected.filter((s) => s !== id);
  if (limit === null || selected.length < limit) return [...selected, id];
  return [...selected.slice(selected.length - limit + 1), id];
}

/** True when saving these would need a spot that is not there: the plan is full and some pick is not already saved (a re-add is an update). */
export function needsReplace(slots: LeagueSlots, selected: ReadonlyArray<string>): boolean {
  if (slots.kind !== "full") return false;
  const saved = slotIds(slots);
  return selected.some((id) => !saved.has(id));
}

export function slotsFullTitle(slots: Extract<LeagueSlots, { kind: "full" }>): string {
  if (!slots.isPro && slots.cap === 1) return "Free includes 1 league, and it is in use";
  return `All ${slots.cap} of your league spots are in use`;
}

/** Names what uses the spots; says "archived" for an archived one, because that league is hidden everywhere else. */
export function slotsFullBody(slots: Extract<LeagueSlots, { kind: "full" }>): string {
  const names = slots.leagues.map(slotLeagueLabel);
  const hidden = slots.leagues.some((l) => l.archived);
  const who = names.length === 1 ? `${names[0]} is using it.` : `They are ${names.join(", ")}.`;
  return hidden ? `${who} An archived league still uses a spot.` : who;
}

export function replaceTargetLabel(league: SlotLeague): string {
  return `Replace ${slotLeagueLabel(league)}`;
}

export function replaceConfirmTitle(oldName: string, newName: string): string {
  return `Replace ${oldName} with ${newName}?`;
}

export function replaceConfirmBody(oldName: string): string {
  return `${oldName} is removed from your account, you can add it again later.`;
}

export const REPLACE_CONFIRM_LABEL = "Replace";
export const REPLACE_PICK_TARGET = "Pick the league to replace";

/** Said after a swap did not go through; the old league is still there. */
export function replaceFailedMessage(oldName: string): string {
  return `Could not swap the leagues just now. ${oldName} is still on your account. Try again.`;
}

export function openLeagueLabel(league: SlotLeague): string {
  return `Open ${slotLeagueName(league)}`;
}

/** Where an archived league is managed (restore or remove) on every plan. */
export const ARCHIVED_MANAGE_LABEL = "Restore or remove it in Account";
