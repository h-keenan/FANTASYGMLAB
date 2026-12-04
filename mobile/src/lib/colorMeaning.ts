/**
 * Colour with meaning (owner-approved 2026-12-04, docs/ui-patterns.md "Colour with meaning"). Pure, import-free, byte-identical
 * twin of mobile/src/lib/colorMeaning.ts (scripts/check_lib_twins.mjs).
 *
 * Every colour answers ONE question:
 *   position = who (chip, avatar ring, 3px row bar)      team = where (decoration only, lib/teamColors.ts)
 *   tier / grade = how good (one-hue ramps, NEVER red)   delta = which way it moved (green up, amber down, slate flat)
 *   category = which module (icon tile + header dot only)  gold = premium only   cyan = interactive
 * A colour never stands alone: positions print letters, tiers print gem pips, grades print the letter, deltas print an
 * arrow and a signed number, categories sit beside an icon and a title.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Grade ramp: green (A) -> slate (F). There is no red grade.
// ---------------------------------------------------------------------------------------------------------------------

export type GradeBand = "a" | "b" | "c" | "d" | "f";

/** "A+" / "B-" / "c" -> its band; null when it is not a letter grade. */
export function gradeBand(grade: string | null | undefined): GradeBand | null {
  const first = (grade ?? "").trim().charAt(0).toUpperCase();
  return first === "A" ? "a" : first === "B" ? "b" : first === "C" ? "c" : first === "D" ? "d" : first === "F" ? "f" : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Delta: a signed change. Green up, amber down, slate flat. Never red.
// ---------------------------------------------------------------------------------------------------------------------

export type DeltaDirection = "up" | "down" | "flat";

/** The direction of a change; `null` when the value is missing or not a finite number (nothing is ever fabricated). */
export function deltaDirection(delta: number | null | undefined, epsilon = 0): DeltaDirection | null {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return null;
  return delta > epsilon ? "up" : delta < -epsilon ? "down" : "flat";
}

export const DELTA_ARROW: Record<DeltaDirection, string> = { up: "▲", down: "▼", flat: "–" };
export const DELTA_WORD: Record<DeltaDirection, string> = { up: "up", down: "down", flat: "no change" };

/** "+4.2" / "−3" / "0": a signed magnitude with a real minus sign. `decimals` fixes the places; `suffix` is appended ("%", " pts"). */
export function formatDeltaValue(delta: number, decimals = 0, suffix = ""): string {
  const abs = Math.abs(delta);
  const body = abs.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const sign = delta > 0 && abs > 0 ? "+" : delta < 0 && Number(body.replace(/,/g, "")) !== 0 ? "−" : "";
  return `${sign}${body}${suffix}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Category: the Today / module accents (icon tile + header dot only).
// ---------------------------------------------------------------------------------------------------------------------

export type CategoryKey = "lineup" | "waivers" | "trades" | "news" | "playoffs" | "nextWeek";
export const CATEGORY_KEYS: ReadonlyArray<CategoryKey> = ["lineup", "waivers", "trades", "news", "playoffs", "nextWeek"];
