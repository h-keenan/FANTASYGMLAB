import { isEspnLeagueId } from './leaguePlatform.ts';

/** Whether a caller may start the unread-alerts read (lib/useUnreadAlerts.ts). Pure, so the rule is tested. */
export function unreadReadAllowed(input: { restoring: boolean; active: boolean; leagueId: string }): boolean {
  return !input.restoring && input.active && Boolean(input.leagueId) && !isEspnLeagueId(input.leagueId);
}
