/**
 * Waivers page view logic: the hero pickup, the pick rows, and the "See all N" copy. Pure and import-free; byte-identical
 * twin of mobile/src/lib/waiverPickView.ts (scripts/check_lib_twins.mjs). Sentence case, middle dots, never an em-dash.
 * Money and gains are green, a trailing or negative value is a muted neutral, never red.
 */

/** How many picks show in a list before its "See all N" row expands the rest in place. */
export const WAIVER_LIST_SHOWN = 3;

export const WAIVER_PICK_COPY = {
  heroKicker: "Best add this week",
  reviewAdd: "Review add",
  review: "Review",
  expandHint: "Tap to expand",
  showFewer: "Show fewer",
  whyToggle: "Why this add",
  whyHide: "Hide why",
  valueLabel: "value",
  neverPlayed: "Hasn't played an NFL game yet",
} as const;

export type PickTone = "positive" | "accent" | "caution" | "neutral";

export interface PickLike {
  player_id: string;
  name?: string | null;
  team?: string | null;
  position?: string | null;
  age?: number | null;
  value: number;
  value_delta: number | null;
  acquisition?: "free_agent_now" | "on_waivers" | "locked_until_waivers" | "unknown" | null;
  why?: string;
  also?: string[];
  week_only?: boolean;
  stash_for?: { name: string } | null;
  block_for?: { team_name: string | null; meet_note: string | null } | null;
  next_year_gain?: number;
  fills_future_gap?: boolean;
  evidence: {
    ppg: number | null;
    position_rank: number | null;
    cost: { text?: string };
    usage: { snap_delta: number | null; target_share_pct?: number | null } | null;
  };
  add_drop: {
    drop: { name: string | null } | null;
    drop_cost: { value: number } | null;
  };
}

const money = (n: number): string => Math.round(n).toLocaleString("en-US");

/** "NYG · TE · free agent, no bid". */
export function acquisitionLine(acq: PickLike["acquisition"]): string | null {
  if (acq === "free_agent_now") return "free agent, no bid";
  if (acq === "on_waivers") return "on waivers";
  if (acq === "locked_until_waivers") return "locked until waivers";
  return null;
}

/** Header count while a list is collapsed: "top 3 of 6"; null when nothing is hidden. */
export function topCountLabel(total: number, shown: number = WAIVER_LIST_SHOWN): string | null {
  return total > shown ? `top ${shown} of ${total}` : null;
}

/** "See all 6 dynasty upside" while closed, "Show fewer" once open; null when nothing is hidden. */
export function seeAllLabel(noun: string, total: number, shown: number, open: boolean): string | null {
  if (total <= shown) return null;
  return open ? WAIVER_PICK_COPY.showFewer : `See all ${total} ${noun}`;
}

/** "4 more" on the closed expand row. */
export function moreCountLabel(total: number, shown: number = WAIVER_LIST_SHOWN): string {
  return `${Math.max(0, total - shown)} more`;
}

/** A signed gain: "+545 value" in green, a flat or negative one in a muted neutral (never red). */
export function gainChip(delta: number | null | undefined): { label: string; tone: PickTone } | null {
  if (delta == null) return null;
  const r = Math.round(delta);
  if (r > 0) return { label: `+${money(r)} ${WAIVER_PICK_COPY.valueLabel}`, tone: "positive" };
  return { label: `${r < 0 ? "-" : ""}${money(Math.abs(r))} ${WAIVER_PICK_COPY.valueLabel}`, tone: "neutral" };
}

export interface HeroPickView {
  title: string;
  subtitle: string;
  /** The big green number on the right; null when the add does not gain value. */
  gain: { value: string; label: string } | null;
  /** Drop value against add value, drawn as one split bar; null without a priced drop. */
  split: { dropLabel: string; addLabel: string; dropFraction: number } | null;
}

export function heroPickView(item: PickLike, short: (name: string | null | undefined) => string): HeroPickView {
  const name = short(item.name);
  const sub = [item.team || "FA", item.position, acquisitionLine(item.acquisition)].map((p) => (p ?? "").trim()).filter(Boolean).join(" · ");
  const delta = item.value_delta;
  const gain = delta != null && delta > 0 ? { value: `+${money(delta)}`, label: WAIVER_PICK_COPY.valueLabel } : null;
  const drop = item.add_drop.drop;
  const dropValue = item.add_drop.drop_cost?.value ?? null;
  const total = dropValue != null ? dropValue + item.value : 0;
  const split =
    drop && dropValue != null && total > 0
      ? { dropLabel: `Drop ${short(drop.name)} ${money(dropValue)}`, addLabel: `${name} ${money(item.value)}`, dropFraction: Math.min(0.9, Math.max(0.1, dropValue / total)) }
      : null;
  return { title: `Add ${name}`, subtitle: sub, gain, split };
}

export interface PickRowView {
  title: string;
  sub: string;
  value: string;
  valueLabel: string;
  gain: { label: string; tone: PickTone } | null;
  /** 0..1 width of the gain bar relative to the biggest gain in the list. */
  gainFill: number;
}

export function pickRowView(item: PickLike, short: (name: string | null | undefined) => string, maxGain: number): PickRowView {
  const rank = item.evidence.position_rank != null && item.position ? `${item.position}${item.evidence.position_rank}` : null;
  const sub = [item.team || "FA", item.age != null ? String(item.age) : null, rank].filter(Boolean).join(" · ");
  const delta = item.value_delta;
  const fill = delta != null && delta > 0 && maxGain > 0 ? Math.min(1, Math.max(0.06, delta / maxGain)) : 0;
  return { title: short(item.name), sub, value: money(item.value), valueLabel: WAIVER_PICK_COPY.valueLabel, gain: gainChip(delta), gainFill: fill };
}

/** The biggest positive gain in a list; the bars scale against it. */
export function maxPickGain(items: ReadonlyArray<Pick<PickLike, "value_delta">>): number {
  return items.reduce((m, i) => Math.max(m, i.value_delta ?? 0), 0);
}

/** Neutral chip for a dynasty stash with no NFL game on record (server flag `never_played`). Null for everyone else. */
export function neverPlayedChip(item: { never_played?: boolean | null }): { label: string; tone: PickTone } | null {
  return item.never_played ? { label: WAIVER_PICK_COPY.neverPlayed, tone: "neutral" } : null;
}

/** The small reason chips under the expanded why text. Amber and green only, never red. */
export function pickDetailChips(item: PickLike): Array<{ label: string; tone: PickTone }> {
  const chips: Array<{ label: string; tone: PickTone }> = [];
  if (item.week_only) chips.push({ label: "This week only", tone: "caution" });
  if (item.stash_for) chips.push({ label: `Covers ${item.stash_for.name}`, tone: "positive" });
  if (item.block_for?.meet_note) chips.push({ label: `${item.block_for.team_name ?? "Opponent"}: ${item.block_for.meet_note}`, tone: "caution" });
  if (item.next_year_gain) chips.push({ label: `+${money(item.next_year_gain)} value next year`, tone: "positive" });
  if (item.fills_future_gap) chips.push({ label: "Fills a future gap", tone: "accent" });
  if (item.evidence.cost.text) chips.push({ label: item.evidence.cost.text, tone: "neutral" });
  if (item.evidence.ppg != null) chips.push({ label: `${item.evidence.ppg.toFixed(1)} ppg`, tone: "neutral" });
  const u = item.evidence.usage;
  if (u?.snap_delta != null) chips.push({ label: `snaps ${u.snap_delta > 0 ? "+" : ""}${u.snap_delta}`, tone: "neutral" });
  else if (u?.target_share_pct != null) chips.push({ label: `${u.target_share_pct}% target share`, tone: "neutral" });
  if (item.also && item.also.length > 0) chips.push({ label: `Also: ${item.also.join(", ")}`, tone: "neutral" });
  return chips;
}
