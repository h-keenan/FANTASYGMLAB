/**
 * A roster row's sub line without the injury word when the injury chip already says it ("QB · PHI", not "QB · PHI · Injured reserve"
 * next to an IR chip). rosterRowView (a web twin) puts the status last in the sub line whenever the player has an injury label, so
 * the last part is dropped only then, and only when the row really draws the chip.
 */
export function subWithoutChipStatus(sub: string, hasChip: boolean, hasInjuryLabel: boolean): string {
  if (!hasChip || !hasInjuryLabel) return sub;
  const parts = sub.split(' · ');
  return parts.length > 1 ? parts.slice(0, -1).join(' · ') : sub;
}
