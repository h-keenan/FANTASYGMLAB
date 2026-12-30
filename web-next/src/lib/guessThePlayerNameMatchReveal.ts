/**
 * The result line under a Name Match answer (app and web, byte-identical twin). It only says which name had the better week
 * when the two stat lines show it: the server pairs the stat lines at random between a known and a lesser-known name, so the
 * line is worded from the real points, never assumed.
 */
type Slot = { fantasy_points_ppr: number };

export function nameMatchRevealLine(
  correct: boolean,
  slots: Record<string, Slot> | null | undefined,
  pairing: { famous_slot: string; obscure_slot: string } | null | undefined,
): string {
  const lead = correct ? 'Correct!' : 'Not quite.';
  const famous = pairing ? slots?.[pairing.famous_slot]?.fantasy_points_ppr : undefined;
  const obscure = pairing ? slots?.[pairing.obscure_slot]?.fantasy_points_ppr : undefined;
  if (typeof famous !== 'number' || typeof obscure !== 'number') return lead;
  if (obscure > famous) return `${lead} The lesser-known name actually had the better week!`;
  if (famous > obscure) return `${lead} The bigger name had the better week.`;
  return `${lead} Both had the same week.`;
}
