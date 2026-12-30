/**
 * The per-page not-ready sentences and the button under them (mobile only; the shared classification is notReadyMessages.ts,
 * byte-identical with web). Each page words the "link your account" and "empty roster" reasons its own way, as the web pages do.
 */
import { notReadyReasonMessage } from './notReadyMessages.ts';

const LEAGUE_LINK_REASONS = new Set(['no_sleeper_username_linked', 'sleeper_user_not_found', 'not_a_member_of_league']);

/** What the button under a not-ready note does: a missing link is fixed on the Account page, anything else is worth checking again. */
export type NotReadyAction = { kind: 'account'; label: string } | { kind: 'retry'; label: string };

export function notReadyAction(reason: string): NotReadyAction {
  if (LEAGUE_LINK_REASONS.has(reason) || reason === 'espn_team_not_selected') {
    return { kind: 'account', label: 'Open Account' };
  }
  return { kind: 'retry', label: 'Check again' };
}

export const myTeamReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Link your Sleeper account and join this league from Home to see your lineup.',
    emptyRoster: 'Your roster in this league looks empty.',
  });

export const waiversReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Link your Sleeper account and join this league from Home to see waivers.',
    emptyRoster: "Your roster in this league looks empty, so there's nothing to weigh adds against yet.",
  });

export const matchupReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: "Link your Sleeper account and join this league to see this week's matchup.",
    emptyRoster: "This roster doesn't have any players yet.",
  });

export const todayReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Connect your Sleeper account to see what to do today.',
    emptyRoster: "Your roster doesn't have any players yet. This is expected if your draft is still in progress.",
  });
