/**
 * THE sub-line ladder (docs/ui-patterns.md, "Never ellipsize"): the line under a player name (TEAM · Age · Bye · PROJ) is
 * never cut with an ellipsis. When it does not fit the width it has, whole parts leave in a fixed order: Age first, then the
 * team, then a Bye that is not close. The projection, the status, a bye that is soon (the warning tone) and any caller stat
 * never leave. If only those remain and still do not fit, the line wraps onto a second line (every part is nowrap, so a
 * part is never split). Web (ui/PlayerMetaLine.tsx) and app (components/PlayerMetaLine.tsx) both measure the width they
 * got and call this one function, so the two platforms drop the same parts at the same width.
 */
export type MetaPart = {
  key: string;
  text: string;
  tone?: string;
  /** The position this part names ("pos"): drawn bold in that position's colour (module 3, player rows). */
  position?: string | null;
};

/**
 * The lead of every player row's meta line (module 3): the position word, bold in its colour ("QB · DET · Age 24"). A row that stands
 * for a lineup slot ("FLEX", "SF") keeps the slot label readable by putting it first ("FLEX · RB · MIN"). These parts never leave the
 * line: `fitMetaParts` only drops age, team and bye. `positionText` is the short code the caller already shows ("SF" for SUPER_FLEX).
 */
export function positionLeadParts(position: string | null | undefined, positionText: string | null | undefined, slot?: string | null): MetaPart[] {
  const parts: MetaPart[] = [];
  const text = (positionText ?? position ?? '').trim();
  const slotText = (slot ?? '').trim();
  // A numbered slot of the player's own position ("RB1") already names the position: one word, not "RB1 · RB".
  if (text && slotText.toLowerCase().startsWith(text.toLowerCase()) && /^\d+$/.test(slotText.slice(text.length))) return [{ key: 'pos', text: slotText, position: position ?? null }];
  if (slotText && slotText.toLowerCase() !== text.toLowerCase()) parts.push({ key: 'slot', text: slotText });
  if (text) parts.push({ key: 'pos', text, position: position ?? null });
  return parts;
}

/** Lowest rung first: the first key here that is present leaves first. */
export const META_DROP_ORDER = ["age", "team", "bye"] as const;

/** A generous per-character width as a fraction of the font size (bold digits and capitals run wide), plus the " · " joint. */
const CHAR_EM = 0.62;
const JOINT_EM = 1.1;

export function estimateMetaWidth(parts: readonly MetaPart[], fontPx: number): number {
  const chars = parts.reduce((n, p) => n + p.text.length, 0);
  return chars * CHAR_EM * fontPx + Math.max(0, parts.length - 1) * JOINT_EM * fontPx;
}

/** Can this part ever leave? Never a warning-tone part (a bye that is soon) and never a key outside the ladder. */
function droppable(part: MetaPart): boolean {
  return (META_DROP_ORDER as readonly string[]).includes(part.key) && part.tone !== "warning";
}

/** The parts that fit `availablePx` after dropping in ladder order (all of them when width is unknown). */
export function fitMetaParts(parts: readonly MetaPart[], availablePx: number | null | undefined, fontPx = 13): MetaPart[] {
  // A part with no words is not a part: keeping it would draw a joint with nothing after it (" ·" before PROJ).
  const present = parts.filter((p) => p.text.trim() !== "");
  if (availablePx == null || !(availablePx > 0)) return present;
  let kept = [...present];
  for (const key of META_DROP_ORDER) {
    if (estimateMetaWidth(kept, fontPx) <= availablePx) break;
    const at = kept.findIndex((p) => p.key === key && droppable(p));
    if (at >= 0) kept = kept.filter((_, i) => i !== at);
  }
  return kept;
}

/** Keys for the plain "TEAM, Age n, BYE n" strings of playerRowModel (no caller keys): so the ladder knows which is which. */
export function metaPartsFromStrings(meta: readonly string[]): MetaPart[] {
  return meta.map((text, i) => ({ key: /^age\b/i.test(text) ? "age" : /^bye\b/i.test(text) ? "bye" : i === 0 && !/\d/.test(text) && text.length <= 4 ? "team" : `m${i}`, text }));
}

/** A piece longer than this may wrap inside itself; a shorter one ("Bye 7", "PROJ 12.1") stays in one piece. */
const WHOLE_PART_CHARS = 14;

/**
 * A ready-made "POS · TEAM · note" line as row parts: the position leads in its colour, and is never said twice.
 * Nothing leaves this line when it is narrow (the page chose every fact in it): it wraps instead.
 */
export function metaPartsFromLine(position: string | null | undefined, line: string | null | undefined, slot?: string | null): MetaPart[] {
  const lead = positionLeadParts(position, position, slot);
  const pieces = (line ?? '').split(' · ').map((t) => t.trim()).filter(Boolean);
  const said = position ? pieces.findIndex((t) => t.toLowerCase() === position.toLowerCase()) : -1;
  if (said >= 0) pieces.splice(said, 1);
  return [...lead, ...pieces.map((text, i): MetaPart => ({ key: text.length > WHOLE_PART_CHARS ? `detail${i}` : `m${i}`, text }))];
}
