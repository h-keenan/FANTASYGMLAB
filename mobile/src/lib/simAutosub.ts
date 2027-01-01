// Autosub in Fantasy Sim: a starter who does not play is replaced by a bench player who did. The server decides everything (who steps in, why, whether
// anyone can); these helpers only word what it sent and pick which lines to draw. Nothing here works out a sub. Every helper answers "nothing" when
// the field is missing (an older game, ranked, a real NFL league), so the screens draw no line and leave no gap.
// Pure and byte-identical web/mobile (scripts/check_lib_twins.mjs).

/** The switch block of a lineup read. Absent on an older game, ranked play and real NFL leagues. */
export interface SimAutosubState {
  on: boolean;
  /** A friends league whose Commissioner turned it off: nobody gets subs and it cannot be changed from a seat. */
  by_commissioner: boolean;
}

export interface SimSubPlayer {
  id: string;
  name: string;
  pos: string;
  team?: string | null;
  age?: number | null;
  headshot_id?: string | null;
}

/** Who would play for a starter who is out now (lineup read), as the server sent it. */
export interface SimSlotSubInfo {
  player: SimSubPlayer;
  reason: string;
  note: string;
}

/** The two additive fields of a lineup slot. */
export interface SimSlotAutosub {
  backup?: SimSubPlayer | null;
  sub?: SimSlotSubInfo | null;
  /** The starter in this slot (status is all the client needs to know he is out or on a bye). */
  player?: { status?: string | null } | null;
}

export const AUTOSUB_LABEL = "Autosub";
export const AUTOSUB_ON_NOTE = "On. A starter who does not play is replaced by a backup.";
export const AUTOSUB_OFF_NOTE = "Off. A starter who does not play scores 0.";
export const AUTOSUB_BY_COMMISSIONER = "The Commissioner turned this off for the whole league.";
export const AUTOSUB_SWITCH_FAILED = "Could not save that. Try again.";
export const NO_SUB_TEXT = "No sub available";
export const SUB_TAG = "Sub";
export const BACKUP_LABEL = "Backup";
export const BACKUP_AUTOMATIC = "Automatic";
export const BACKUP_CHANGE = "Change";
export const BACKUP_SHEET_TITLE = "Choose a backup";
export const BACKUP_SHEET_EMPTY = "No one on your bench can play this spot.";
export const BACKUP_FAILED = "Could not save that backup. Try again.";

/** Note under the solo switch. */
export function autosubSwitchNote(on: boolean): string {
  return on ? AUTOSUB_ON_NOTE : AUTOSUB_OFF_NOTE;
}

/** Does this lineup read carry autosub at all (and is it on)? Rows draw nothing otherwise. */
export function autosubActive(autosub: SimAutosubState | null | undefined): autosub is SimAutosubState {
  return Boolean(autosub && autosub.on);
}

/** "A. Keller Jr." from "Austin Keller Jr."; a one-word name (a defense) stays whole. */
export function subShortName(name: string): string {
  const words = name.replace(/\s+/g, " ").trim().split(" ");
  if (words.length < 2 || !words[0]) return name.trim();
  return `${words[0][0]}. ${words.slice(1).join(" ")}`;
}

export type SimRowAutosub =
  | { kind: "sub"; text: string; player: SimSubPlayer }
  | { kind: "backup"; text: string; player: SimSubPlayer }
  | { kind: "no_sub"; text: string; player: null };

function outNow(slot: SimSlotAutosub): boolean {
  const status = slot.player?.status;
  return status === "out" || status === "bye";
}

/**
 * The one extra line a lineup row may carry. The sub who would play now wins over a chosen backup (he is who plays); a chosen backup shows
 * while the starter is fine; a starter who is out with nobody to step in says so (only while autosub is on). Anything else: null, the row keeps its height.
 */
export function slotAutosubLine(slot: SimSlotAutosub, autosub: SimAutosubState | null | undefined): SimRowAutosub | null {
  if (!autosub) return null;
  if (autosub.on && slot.sub?.player) return { kind: "sub", text: `Sub: ${subShortName(slot.sub.player.name)}`, player: slot.sub.player };
  if (slot.backup) return { kind: "backup", text: `${BACKUP_LABEL}: ${subShortName(slot.backup.name)}`, player: slot.backup };
  if (autosub.on && outNow(slot)) return { kind: "no_sub", text: NO_SUB_TEXT, player: null };
  return null;
}

/** The screen-reader sentence for a row line, with the starter named: "Malik Ross is out. Sub: A. Keller Jr." */
export function slotAutosubSpoken(starterName: string, line: SimRowAutosub): string {
  if (line.kind === "backup") return `${starterName} has a chosen backup. ${line.text}`;
  return `${starterName} is not expected to play. ${line.text}`;
}

/** The Backup line of an open row: chosen name, "Auto: <name>" when a sub is lined up, else "Auto". */
export function backupSummary(slot: SimSlotAutosub): { text: string; chosen: boolean } {
  if (slot.backup) return { text: slot.backup.name, chosen: true };
  if (slot.sub?.player) return { text: `Auto: ${slot.sub.player.name}`, chosen: false };
  return { text: "Auto", chosen: false };
}

/** Bench players who can fill a slot. `accepts` is the app's own position rule (simSlotAccepts), so flex rules live in one place. */
export function backupChoices<S extends string, P extends { id: string; pos: string }>(slot: S, bench: readonly P[], accepts: (slot: S, pos: P["pos"]) => boolean): P[] {
  return bench.filter((p) => accepts(slot, p.pos));
}

export interface SimAutosubPart {
  key: string;
  text: string;
  tone: "success" | "warning" | "muted";
}

/** Header parts for the Lineup module, after "1 out": "sub in" (green), "2 subs in", or "No sub available" (yellow). Empty when autosub is absent or off. */
export function autosubParts(slots: readonly SimSlotAutosub[], autosub: SimAutosubState | null | undefined): SimAutosubPart[] {
  if (!autosubActive(autosub)) return [];
  const subs = slots.filter((s) => s.sub?.player).length;
  const none = slots.filter((s) => !s.sub?.player && outNow(s)).length;
  const out: SimAutosubPart[] = [];
  if (subs > 0) out.push({ key: "sub", text: subs === 1 ? "sub in" : `${subs} subs in`, tone: "success" });
  if (none > 0) out.push({ key: "nosub", text: NO_SUB_TEXT, tone: "warning" });
  return out;
}

// ------------------------------------------------------------------------------------------------------------ the week recap

/** The fields a recap starter row may carry. */
export interface SimRecapSubFields {
  sub_for?: { name: string } | null;
  sub_reason?: string | null;
  sub_note?: string | null;
  no_sub?: boolean | null;
  player?: { name: string } | null;
}

function lowerFirst(text: string): string {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

/** Is this recap row a sub (a reason came with it)? */
export function isRecapSub(row: SimRecapSubFields): boolean {
  return Boolean(row.sub_reason) || Boolean(row.sub_for);
}

/** "In for M. Ross, out (ankle)". An empty spot has nobody to name: "In an empty spot". */
export function recapSubNote(row: SimRecapSubFields): string {
  if (!isRecapSub(row)) return "";
  const note = row.sub_note ? lowerFirst(row.sub_note) : "";
  if (!row.sub_for) return row.sub_reason === "empty" || !note ? "In an empty spot" : `In ${note}`;
  return note ? `In for ${subShortName(row.sub_for.name)}, ${note}` : `In for ${subShortName(row.sub_for.name)}`;
}

/** What a recap row adds: a green "Sub" tag and its note, or a plain "No sub available". Null for every other row. */
export function recapRowAutosub(row: SimRecapSubFields): { tag: string | null; note: string; tone: "success" | "muted" } | null {
  if (isRecapSub(row)) return { tag: SUB_TAG, note: recapSubNote(row), tone: "success" };
  if (row.no_sub) return { tag: null, note: NO_SUB_TEXT, tone: "muted" };
  return null;
}

/** "1 autosub", "2 autosubs"; empty when nobody was swapped in. */
export function recapAutosubCount(rows: readonly SimRecapSubFields[]): string {
  const n = rows.filter(isRecapSub).length;
  return n === 0 ? "" : n === 1 ? "1 autosub" : `${n} autosubs`;
}

/** One line per sub for the story: "Autosub put A. Keller Jr. in for M. Ross." */
export function recapSubLines(rows: readonly SimRecapSubFields[]): string[] {
  const lines: string[] = [];
  for (const row of rows) {
    if (!isRecapSub(row) || !row.player) continue;
    const inn = subShortName(row.player.name);
    lines.push(row.sub_for ? `Autosub put ${inn} in for ${subShortName(row.sub_for.name)}.` : `Autosub put ${inn} in an empty spot.`);
  }
  return lines;
}
