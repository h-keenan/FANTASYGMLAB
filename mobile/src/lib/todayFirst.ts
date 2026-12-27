import type { Decision, DecisionSwap } from "./decisionQueue";
import { shortPlayerName } from "./playerNameDisplay.ts";
import { todayDoFirstView, todayPriorityFromSwap, type TodayDoFirstView, type TodayPriorityView } from "./todayHeroView.ts";
import type { OverviewKey, OverviewPlayer, OverviewRow, TodayOverview } from "./todayOverview.ts";
import { todayMatchupMove } from "./todayView.ts";

/**
 * Today's phone structure as pure data: ONE "Do this first" decision (the top of the ranked queue) and the short "Also today"
 * rows (waiver add, trade, news, and the lineup when it is not the hero) that sit under it. Byte-identical twin on web and
 * mobile (scripts/check_lib_twins.mjs), so the two platforms cannot drift. Nothing here is estimated: every field is read
 * from the decision queue or the overview rows; a row with no data is simply not listed. Sentence case, middle dots, never
 * an em-dash. Colour rule: a bid is money (green), a value gain is a gain (green), nothing here is ever red.
 */

export interface DoThisFirst {
  decision: Decision;
  kind: Decision["kind"];
  /** The lineup hero (two faces, one green gain) when the top decision is a lineup swap with a named replacement. */
  lineup: { view: TodayPriorityView; swap: DecisionSwap } | null;
  /** The generic hero (every other kind, and a lineup decision with no named replacement). */
  view: TodayDoFirstView;
  /** The waiver row's bid text ("Bid $4-$7") when the decision is the waiver add; null otherwise. */
  bidLine: string | null;
  /** One quiet line under the title ("2 lineup issues"), from the overview's lineup row; null when it has none. */
  note: string | null;
}

/** The one top decision, or null when the queue is empty. `queue.all[0]` is the highest-ranked decision (lib/decisionQueue.ts). */
export function buildDoThisFirst(queue: { all: ReadonlyArray<Decision> }, overview: TodayOverview): DoThisFirst | null {
  const decision = queue.all[0];
  if (!decision) return null;
  const waivers = overview.rows.find((r) => r.key === "waivers");
  const lineupRow = overview.rows.find((r) => r.key === "lineup");
  const bidLine = decision.kind === "waiver" ? waivers?.chip ?? null : null;
  const move = decision.kind === "lineup" ? todayMatchupMove(decision.swaps) : null;
  const view = move ? todayPriorityFromSwap(move.swap) : null;
  return {
    decision,
    kind: decision.kind,
    lineup: move && view ? { view, swap: move.swap } : null,
    view: todayDoFirstView(decision, bidLine),
    bidLine,
    note: decision.kind === "lineup" && lineupRow?.state === "act" ? lineupRow.status : null,
  };
}

export type AlsoTodayKey = Extract<OverviewKey, "lineup" | "waivers" | "trades" | "news">;

/** A bid is money (green), a "+450 value" is a value gain (the shared Delta pill), anything else is a plain accent badge. */
export interface AlsoTodayChip {
  label: string;
  kind: "bid" | "value" | "other";
  /** The signed number for a value chip ("+450 value" is 450); null otherwise. */
  value: number | null;
}

/** A piece of a row title: plain words, or a player name (the screen draws it with the shared PlayerName, "J. Surname", never cut). */
export type AlsoTodayPart = { text: string } | { player: string };

export interface AlsoTodayRow {
  key: AlsoTodayKey;
  title: string;
  /** The title as words and player names, so a name is always drawn by the shared name component. `title` is the same text. */
  parts: AlsoTodayPart[];
  /** One short muted line ("WR · KC", "Deadline Wk 12", "2h ago"); null when there is none. */
  sub: string | null;
  chip: AlsoTodayChip | null;
  /** The faces on the row (at most two, never an initials stand-in beyond the shared avatar slot's own fallback). */
  players: OverviewPlayer[];
}

const VALUE_CHIP = /^([+−-])\s?(\d[\d,]*(?:\.\d+)?)\s+value\b/i;

function chipFor(r: OverviewRow): AlsoTodayChip | null {
  if (!r.chip) return null;
  const m = r.key === "trades" ? VALUE_CHIP.exec(r.chip) : null;
  if (m) {
    const n = Number(m[2].replace(/,/g, ""));
    return { label: r.chip, kind: "value", value: m[1] === "+" ? n : -n };
  }
  return { label: r.chip, kind: r.key === "waivers" && /^bid\b/i.test(r.chip) ? "bid" : "other", value: null };
}

const text = (t: string): AlsoTodayPart => ({ text: t });
const named = (...parts: AlsoTodayPart[]): { title: string; parts: AlsoTodayPart[] } => ({
  title: parts.map((x) => ("player" in x ? shortPlayerName(x.player) : x.text)).join(""),
  parts,
});

function rowFor(r: OverviewRow, heroKind: Decision["kind"] | null): AlsoTodayRow | null {
  const chip = chipFor(r);
  switch (r.key) {
    case "lineup": {
      // The hero already says the top swap; when more is behind the lineup row, it stays as ONE row ("2 lineup issues") whose tap lists every swap.
      if (heroKind === "lineup") return r.details.length > 1 ? { key: "lineup", ...named(text(r.status)), sub: null, chip: null, players: r.faces.slice(0, 2) } : null;
      const into = r.swap?.replacement;
      if (!into) return r.status ? { key: "lineup", ...named(text(r.status)), sub: null, chip: null, players: r.faces.slice(0, 2) } : null;
      const title = r.swap?.out ? named(text("Start "), { player: into.name }, text(" over "), { player: r.swap.out.name }) : named(text("Fill an empty slot with "), { player: into.name });
      return { key: "lineup", ...title, sub: r.status || null, chip: null, players: r.swap?.out ? [into, r.swap.out] : [into] };
    }
    case "waivers": {
      const lead = r.players[0];
      if (!lead) return null;
      return { key: "waivers", ...named(text("Add "), { player: lead.name }), sub: r.caption, chip, players: [lead] };
    }
    case "trades": {
      const faces = [r.give[0], r.get[0]].filter((p): p is OverviewPlayer => Boolean(p));
      return { key: "trades", ...named(text(r.partner ? `Trade with ${r.partner}` : r.status)), sub: r.caption, chip, players: faces };
    }
    case "news": {
      const p = r.players[0];
      if (!p) return null;
      return { key: "news", ...named(text(r.status)), sub: r.caption, chip, players: [p] };
    }
    default:
      return null;
  }
}

export type MoreTodayKey = Extract<OverviewKey, "playoffs" | "nextWeek">;
export type MoreTodayRow = Omit<AlsoTodayRow, "key"> & { key: MoreTodayKey };

/** The phone's "More" group: the Playoffs and Next week rows (same model rows the desktop tiles draw), one line each: label, the row's own status line, and a chip from data the row already has (playoff odds, the next week number). */
export const MORE_TODAY_KEYS: ReadonlyArray<MoreTodayKey> = ["playoffs", "nextWeek"];
export function moreToday(overview: TodayOverview): MoreTodayRow[] {
  const out: MoreTodayRow[] = [];
  for (const key of MORE_TODAY_KEYS) {
    const r = overview.rows.find((x) => x.key === key);
    if (!r) continue;
    const label = key === "playoffs" && r.ring != null ? `${r.ring}%` : key === "nextWeek" ? r.note : null;
    out.push({ key, title: r.label, parts: [text(r.label)], sub: r.status || null, chip: label ? { label, kind: "other", value: null } : null, players: [] });
  }
  return out;
}

/** Which overview rows the phone folds into the hero or the Also today group: the rows that have something to do. */
export const ALSO_TODAY_KEYS: ReadonlyArray<AlsoTodayKey> = ["lineup", "waivers", "trades", "news"];

/**
 * The "Also today" rows: every overview row with something to act on (lineup, waiver add, trade, news), in the model's order,
 * except the one the hero already carries (`heroKind`: a waiver hero covers the waiver row; a lineup hero covers the top swap, and the
 * lineup row stays only when more swaps sit behind it), so each action has ONE home. Rows that are handled or unavailable stay in their own quiet tiles, not here.
 */
export function alsoToday(overview: TodayOverview, heroKind: Decision["kind"] | null = null): AlsoTodayRow[] {
  const out: AlsoTodayRow[] = [];
  for (const r of overview.rows) {
    if (r.state !== "act") continue;
    if (!(ALSO_TODAY_KEYS as ReadonlyArray<OverviewKey>).includes(r.key)) continue;
    if (r.key === "waivers" && heroKind === "waiver") continue;
    const row = rowFor(r, heroKind);
    if (row) out.push(row);
  }
  return out;
}

/** The overview rows the phone does not draw as tiles (the hero or an Also today row carries them): same rule, as keys. */
export function foldedKeys(overview: TodayOverview, heroKind: Decision["kind"] | null = null): Set<OverviewKey> {
  const keys = new Set<OverviewKey>(alsoToday(overview, heroKind).map((r) => r.key));
  if (heroKind === "lineup" && overview.rows.some((r) => r.key === "lineup" && r.state === "act")) keys.add("lineup");
  if (heroKind === "waiver" && overview.rows.some((r) => r.key === "waivers" && r.state === "act")) keys.add("waivers");
  return keys;
}
