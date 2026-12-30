/** The line under a team's roster when some of its players could not be shown (no details for them yet). Null when none were left out. */
export function rosterHiddenNote(hiddenCount: number): string | null {
  if (!Number.isFinite(hiddenCount) || hiddenCount <= 0) return null;
  return hiddenCount === 1
    ? '1 player is not shown because we have no details for him yet.'
    : `${hiddenCount} players are not shown because we have no details for them yet.`;
}
