/**
 * The per-page not-ready sentences and the button under them (mobile only; the shared classification is notReadyMessages.ts,
 * byte-identical with web). Each page words the "link your account" and "empty roster" reasons its own way, as the web pages do.
 */
import { notReadyReasonMessage } from './notReadyMessages.ts';
import { ALERTS_LINK_ACCOUNT, ALERTS_USER_NOT_FOUND, MATCHUP_EMPTY_ROSTER, MATCHUP_LINK_ACCOUNT, MATCHUP_NOT_ON_TEAM, TRADE_HUB_EMPTY_ROSTER, TRADE_HUB_LINK_ACCOUNT } from './notReadyCopy.ts';

const LEAGUE_LINK_REASONS = new Set(['no_sleeper_username_linked', 'sleeper_user_not_found', 'not_a_member_of_league']);

/** What the button under a not-ready note does: a missing link is fixed on the Account page, anything else is worth checking again. */
export type NotReadyAction = { kind: 'account'; label: string } | { kind: 'home'; label: string } | { kind: 'retry'; label: string };

/** `platform` is the imported platform's name for an imported league ('' for Sleeper): its missing team is fixed by adding the league again from Home, not on Account. */
export function notReadyAction(reason: string, platform: string = ''): NotReadyAction {
  if (reason === 'league_not_found') return { kind: 'retry', label: 'Try again' };
  if (platform && (LEAGUE_LINK_REASONS.has(reason) || reason === 'espn_team_not_selected')) {
    return { kind: 'home', label: 'Open Home' };
  }
  if (LEAGUE_LINK_REASONS.has(reason) || reason === 'espn_team_not_selected') {
    return { kind: 'account', label: 'Open Account' };
  }
  return { kind: 'retry', label: 'Check again' };
}

export const myTeamReasonMessage = (reason: string, platform: string = ''): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Link your Sleeper account and join this league from Home to see your lineup.',
    emptyRoster: 'Your roster in this league looks empty.',
  }, platform);

export const waiversReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Link your Sleeper account and join this league from Home to see waivers.',
    emptyRoster: "Your roster in this league looks empty, so there's nothing to weigh adds against yet.",
  });

/** Same as the web: a league you are not on says so, rather than asking you to link again. */
export const matchupReasonMessage = (reason: string, platform: string = ''): string | null =>
  reason === 'not_a_member_of_league' && !platform
    ? MATCHUP_NOT_ON_TEAM
    : notReadyReasonMessage(reason, { linkAccount: MATCHUP_LINK_ACCOUNT, emptyRoster: MATCHUP_EMPTY_ROSTER }, platform);

export const todayReasonMessage = (reason: string, platform: string = ''): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Connect your Sleeper account to see what to do today.',
    emptyRoster: "Your roster doesn't have any players yet. This is expected if your draft is still in progress.",
  }, platform);

/** League Rankings: why there are no teams to rank yet (the same three sentences as web's teamRankingsReasonMessage). */
export function rankingsReasonMessage(reason: string): string {
  if (reason === 'no_player_data') return "Player data isn't available right now. Try again in a bit.";
  if (reason === 'no_rankings_data') return "We don't have enough roster data to build League Rankings for this league yet.";
  return "League Rankings aren't available for this league right now.";
}

export const tradeHubReasonMessage = (reason: string): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: TRADE_HUB_LINK_ACCOUNT,
    emptyRoster: TRADE_HUB_EMPTY_ROSTER,
  });

export const tradeAnalyzerReasonMessage = (reason: string, platform: string = ''): string | null =>
  notReadyReasonMessage(reason, {
    linkAccount: 'Link your Sleeper account and join this league to use the Trade Analyzer. It needs to know which roster is yours.',
    emptyRoster: "This roster doesn't have any players yet.",
  }, platform);

/** Why the roster news feed is empty, by `reason` (Alerts and the News page). */
export const NOT_READY_MESSAGES: Record<string, string> = {
  no_sleeper_username_linked: ALERTS_LINK_ACCOUNT,
  sleeper_user_not_found: ALERTS_USER_NOT_FOUND,
  not_a_member_of_league: MATCHUP_NOT_ON_TEAM,
  empty_roster: 'Your roster in this league is empty.',
  no_player_data: "Couldn't load player data right now.",
};
