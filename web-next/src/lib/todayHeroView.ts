import type { Decision } from "./decisionQueue";
import { shortPlayerName } from "./playerNameDisplay.ts";

/**
 * Shared copy and view logic for the Today hero (the one top priority as two player photos and one big number) and
 * the Today title and section headings. Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs). Sentence
 * case everywhere, middle dots, never an em-dash. Colour rule: a gain is green, nothing here is ever red.
 */

export const TODAY_COPY = {
  title: "Today",
  topPriority: "Top priority",
  doThisFirst: "Do this first",
  alsoToday: "Also today",
  allClear: "All clear",
  nextLockPrefix: "Next lock",
  setLineup: "Plan lineup",
  pointsThisWeek: "points this week",
  stepDone: "done",
  stepOpen: "not done yet",
} as const;

/** The slice of a player the hero reads (a DecisionPlayer satisfies it). */
export interface TodayHeroPlayer {
  id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
}

/** The slice of a lineup swap the hero reads (a DecisionSwap satisfies it). */
export interface TodayHeroSwapInput {
  out: TodayHeroPlayer | null;
  replacement: TodayHeroPlayer | null;
  gain: number | null;
}

export interface TodayPriorityView {
  /** "Start A. Receiver over T. Runner": both names in full ("J. Surname"), never shortened further. */
  title: string;
  /** The one big number: "+3.2", or null when the swap carries no positive gain. */
  gainText: string | null;
  gainLabel: string;
  /** The player coming in first, then the player going out. */
  players: TodayHeroPlayer[];
}

/** "+3.2" for a positive gain, null otherwise. */
export function todayGainText(gain: number | null | undefined): string | null {
  return typeof gain === "number" && Number.isFinite(gain) && gain > 0 ? `+${gain.toFixed(1)}` : null;
}

/** The hero for the best lineup swap, or null when there is no replacement to name. */
export function todayPriorityFromSwap(swap: TodayHeroSwapInput | null | undefined): TodayPriorityView | null {
  const into = swap?.replacement;
  if (!swap || !into || !into.name) return null;
  const title = swap.out
    ? `Start ${shortPlayerName(into.name)} over ${shortPlayerName(swap.out.name)}`
    : `Fill an empty slot with ${shortPlayerName(into.name)}`;
  return {
    title,
    gainText: todayGainText(swap.gain),
    gainLabel: TODAY_COPY.pointsThisWeek,
    players: swap.out ? [into, swap.out] : [into],
  };
}

/** Position room chip tone with red mapped to amber (the floor): a weak room is a caution, never a verdict in red. */
export function todayRoomTone<T extends string>(tone: T): Exclude<T, "danger"> | "warning" {
  return (tone === "danger" ? "warning" : tone) as Exclude<T, "danger"> | "warning";
}

/** Sentence-case kicker tag for a decision kind ("Waivers", "Lineup"); never all caps, so it reads the same on both platforms. */
const KIND_TAG: Record<Decision["kind"], string> = {
  live_draft: "Draft",
  lineup: "Lineup",
  deadline: "Trade deadline",
  injury: "Injury",
  waiver: "Waivers",
  draft: "Draft",
  item: "Priority",
};

/** Split a semicolon-joined reason into one clean line per clause. Pure; the full text is kept (nothing is cut). */
export function reasonToLines(reason: string | null): string[] {
  if (!reason) return [];
  return reason
    .split(/;\s+|;$/)
    .map((part) => part.trim().replace(/[;,]$/, ""))
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
}

export interface TodayDoFirstView {
  kicker: string;
  /** "Claim Q. Ismail", "Fix your lineup": the action as a sentence. */
  title: string;
  /** "TE · CHI" under the title; null when unknown. */
  subtitle: string | null;
  /** The full reason: never cut, never clamped (the card draws every line of it). */
  reason: string | null;
  /** `reason` as clean lines: a semicolon-joined run ("A; B; C") from the server is split into one line per clause (first letter up, no trailing semicolon). Empty when there is no reason. */
  reasonLines: string[];
  /** The player whose photo leads the card; null when the action is about no one in particular. */
  lead: TodayHeroPlayer | null;
  /** Green money figure (a waiver bid), or null. */
  bid: { value: string; label: string } | null;
  /** Who the action covers or replaces ("C. Loveland"), shown as a second photo row when known. */
  covers: { player: TodayHeroPlayer; note: string } | null;
  primaryLabel: string;
}

/**
 * The "Do this first" hero for the top-ranked decision. Data-driven: every kind goes through the same shape, so the
 * game-day and offseason variants can plug in later by supplying their own decision. `bidLine` is the waiver row's bid
 * text ("Bid $0-$1"); a money bid is the only figure drawn green.
 */
export function todayDoFirstView(d: Decision, bidLine?: string | null): TodayDoFirstView {
  const lead = d.players[0] ?? null;
  const leadHero: TodayHeroPlayer | null = lead && lead.name ? { id: lead.id, name: lead.name, position: lead.position, team: lead.team, tier: lead.tier } : null;
  let title = d.title;
  if (d.kind === "waiver" && leadHero) title = `Claim ${shortPlayerName(leadHero.name)}`;
  const subtitle = leadHero ? [leadHero.position, leadHero.team].filter(Boolean).join(" · ") || null : null;
  const money = bidLine && bidLine.startsWith("Bid ") ? bidLine.slice(4) : null;
  const covers = d.kind === "waiver" && d.drop ? { player: { id: d.drop.id, name: d.drop.name, position: d.drop.position, team: d.drop.team, tier: d.drop.tier }, note: "Cut to make room" } : null;
  const reason = (d.why && d.why.trim()) || (d.summary && d.summary !== d.title ? d.summary : null);
  return {
    kicker: `${TODAY_COPY.doThisFirst} · ${KIND_TAG[d.kind]}`,
    title,
    subtitle,
    reason,
    reasonLines: reasonToLines(reason),
    lead: leadHero,
    bid: money ? { value: money, label: "suggested bid" } : null,
    covers,
    primaryLabel: d.kind === "waiver" ? `Claim ${leadHero ? shortPlayerName(leadHero.name) : ""}`.trim() : d.primary.label,
  };
}

/** One "Also today" row: the next ranked decisions, compact. */
export interface TodayAlsoRow {
  key: string;
  tag: string;
  title: string;
  detail: string | null;
  lead: TodayHeroPlayer | null;
}

export function todayAlsoRows(decisions: ReadonlyArray<Decision>, limit = 3): TodayAlsoRow[] {
  return decisions.slice(0, limit).map((d) => {
    const p = d.players[0];
    return {
      key: d.key,
      tag: KIND_TAG[d.kind],
      title: d.kind === "waiver" && p?.name ? `Claim ${shortPlayerName(p.name)}` : d.title,
      detail: d.summary && d.summary !== d.title ? d.summary : null,
      lead: p && p.name ? { id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier } : null,
    };
  });
}

/** The quiet line under an "Also today" row: its kind tag, then the reason ("Lineup · 2 starters questionable"). Web and app show the same words. */
export function todayAlsoSub(row: Pick<TodayAlsoRow, "tag" | "detail">): string {
  return [row.tag, row.detail].filter(Boolean).join(" · ");
}

/** The quiet line under an "All clear" row: the row's label, then its note ("Lineup · 6 of 6 active"). */
export function todayHandledSub(row: { label: string; note?: string | null }): string {
  return [row.label, row.note].filter(Boolean).join(" · ");
}

/** "Next lock: Sun 1:00 PM, your first starter to kick off", or null when the kickoff is unknown. */
export function nextLockLine(lockAtMs: number | null | undefined): string | null {
  if (lockAtMs == null || !Number.isFinite(lockAtMs)) return null;
  const d = new Date(lockAtMs);
  const day = d.toLocaleDateString("en-US", { weekday: "short" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${TODAY_COPY.nextLockPrefix}: ${day} ${time}, your first starter to kick off`;
}
