/**
 * Is a draft-picks answer one we could not read? Only a failed read (the client marks it PICKS_READ_FAILED) or the server saying
 * its data is not ready yet (services/mobile_api_service.py get_league_draft_picks: "no_player_data", "no_rankings_data")
 * leaves the picks unknown. "espn_not_supported" / "manual_not_supported" and an empty list are real answers: this league has
 * no pick data to hold, so held picks are not marked out of date.
 */
export const PICKS_READ_FAILED = 'unavailable';

const NOT_READY = new Set(['no_player_data', 'no_rankings_data']);

export function picksUnread(reason: string | null | undefined): boolean {
  return reason === PICKS_READ_FAILED || (typeof reason === 'string' && NOT_READY.has(reason));
}
