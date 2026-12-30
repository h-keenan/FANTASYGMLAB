/**
 * Shared "not ready yet" classification for the GET endpoints that return a `reason` instead of data (no linked Sleeper
 * username, that username is not a member of the league, an empty roster, no player data). One helper for every page; each page
 * only supplies its own sentence for the reasons that mean "link your account" and "empty roster".
 * Web twin: web-next/src/lib/notReadyMessages.ts (same classification and wording).
 */
const LEAGUE_LINK_REASONS = new Set(['no_sleeper_username_linked', 'sleeper_user_not_found', 'not_a_member_of_league']);

export function notReadyReasonMessage(reason: string, copy: { linkAccount: string; emptyRoster?: string }): string | null {
  // ESPN leagues know "my roster" from the team picked at import, not a Sleeper link.
  if (reason === 'espn_team_not_selected') {
    return "We don't know which team is yours in this league. Add it again from Add a league and pick your team.";
  }
  if (LEAGUE_LINK_REASONS.has(reason)) return copy.linkAccount;
  if (reason === 'empty_roster' && copy.emptyRoster) return copy.emptyRoster;
  if (reason === 'no_player_data') return "Player data isn't available right now. Try again in a bit.";
  return null;
}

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
