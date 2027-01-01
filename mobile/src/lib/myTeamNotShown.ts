/**
 * The one quiet line on My Team for rostered players the page cannot show (GET .../my-team `not_shown_count`: a retired or stale
 * Sleeper record that still holds a roster slot). Twin of mobile/src/lib/myTeamNotShown.ts (identical).
 */
export function myTeamNotShownLine(count: number | null | undefined): string | null {
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n === 1
    ? "1 player on your Sleeper roster isn't shown: retired or no current NFL record."
    : `${n} players on your Sleeper roster aren't shown: retired or no current NFL record.`;
}
