/**
 * Small number and word formats every screen shares, so the same value reads the same everywhere: a signed change,
 * a count with its noun, and a win chance. Pure. Byte-identical in web-next/src/lib and mobile/src/lib (twin check).
 */

/** "+4.2" / "-1.0" / "0.0" for a change. A change that rounds to nothing is a plain zero, never "-0" or "+0.0". */
export function formatSigned(value: number, digits = 1): string {
  const fixed = value.toFixed(digits);
  if (Number(fixed) === 0) return (0).toFixed(digits);
  return value > 0 ? `+${fixed}` : fixed;
}

/** "1 pick" / "2 picks": the count with its noun, singular for exactly one. Pass `many` for an irregular plural. */
export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * A win chance as a whole percent. Only a finished game is certain, so a game still to play shows at most 99%
 * and at least 1%; pass `decided` for a game that is over to show the real 0% or 100%. Null when there is no number.
 */
export function winChancePercent(probability: number | null | undefined, decided = false): number | null {
  if (typeof probability !== "number" || !Number.isFinite(probability)) return null;
  const percent = Math.round(Math.min(1, Math.max(0, probability)) * 100);
  return decided ? percent : Math.min(99, Math.max(1, percent));
}
