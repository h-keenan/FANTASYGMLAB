/**
 * Optional reads on a page (draft picks, rosters, IDP values): the page still opens without them, but a failed one is never
 * silent. `readOptional` keeps the fallback AND says it failed, so the page can show the shared RefreshFailedStrip with Retry
 * (lib/loadState.ts) instead of quietly dropping a module.
 */
export type OptionalRead<T> = { value: T; failed: boolean };

export async function readOptional<T>(read: () => Promise<T>, fallback: T): Promise<OptionalRead<T>> {
  try {
    return { value: await read(), failed: false };
  } catch {
    return { value: fallback, failed: true };
  }
}

/** Plain-words strip text naming what did not load, e.g. "Draft picks and rosters did not load." */
export function optionalFailedText(names: readonly string[]): string {
  if (names.length === 0) return "";
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} did not load.`;
}

/**
 * Is the picks answer one we could not read? Only a failed read, or the server saying its data is not ready yet
 * (services/mobile_api_service.py get_league_draft_picks: "no_player_data", "no_rankings_data"), leaves the picks unknown.
 * "espn_not_supported" / "manual_not_supported" and an empty list are real answers: this league has no pick data to hold.
 */
const PICKS_NOT_READY_REASONS: ReadonlySet<string> = new Set(["no_player_data", "no_rankings_data"]);

export function picksUnread(failed: boolean, reason: string | null | undefined): boolean {
  return failed || (typeof reason === "string" && PICKS_NOT_READY_REASONS.has(reason));
}
