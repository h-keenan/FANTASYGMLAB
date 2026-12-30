/**
 * The "not ready yet" sentences that both the website and the app show for the
 * same situation. One file, byte-identical in web-next/src/lib and
 * mobile/src/lib (scripts/check_lib_twins.mjs), so the two cannot drift.
 */
export const ALERTS_LINK_ACCOUNT = "Add your Sleeper username in Account. Alerts needs to know which players are yours.";
export const ALERTS_USER_NOT_FOUND = "Couldn't find that Sleeper account. Double-check the username in Account.";

export const MATCHUP_LINK_ACCOUNT = "Link your Sleeper account and join this league to see this week's matchup.";
export const MATCHUP_NOT_ON_TEAM = "You don't appear to own a team in this league.";
/** The league's own platform name, so an imported league never says Sleeper. */
export const matchupNoDataMessage = (platform: string): string => `${platform} doesn't have matchups posted for this week yet.`;
export const MATCHUP_EMPTY_ROSTER = "This roster doesn't have any players yet.";

export const TRADE_HUB_LINK_ACCOUNT = "Link your Sleeper account and join this league to see trade ideas for your roster.";
export const TRADE_HUB_EMPTY_ROSTER = "Your roster in this league looks empty, so there's nothing to build trade ideas around yet.";
