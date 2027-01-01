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

/**
 * A server stamp ("2027-01-01 15:18:21 UTC" or an ISO time) as the person's own clock time ("3:18 PM"). A stamp that does not parse is
 * returned as it came, so the line never goes blank.
 */
export function clockFromStamp(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (!text) return "";
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)\s*(UTC|Z)?$/.exec(text);
  const t = m ? new Date(`${m[1]}T${m[2]}Z`) : new Date(text);
  if (Number.isNaN(t.getTime())) return text;
  const h = t.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(t.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
