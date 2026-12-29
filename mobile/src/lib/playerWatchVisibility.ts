/**
 * When the player page shows the Watchlist toggle. The website offers Watch only for a player who is not on your roster; the app
 * matches it, except that a rostered player who is already on the watchlist keeps the toggle, so he can always be removed.
 * `watching` is null until the watchlist has been read (no toggle yet); `onMyRoster` is null while ownership is unknown.
 */
export function showWatchToggle(watching: boolean | null, onMyRoster: boolean | null): boolean {
  if (watching === null) return false;
  if (watching) return true;
  return onMyRoster !== true;
}
