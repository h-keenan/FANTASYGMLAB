/**
 * Pure push-tap routing decision, split out of pushNotifications.ts so it can
 * be unit-tested under plain node (that module imports react-native / expo).
 *
 * Payload shapes come from modules/push_triggers.py:
 *  - league pushes: {league_id, league_name, category, player_id?, player_name?}
 *  - trade follow-up: {type: 'trade_outcome_followup', category:
 *    'trade_followup', outcome_id, league_id}
 *  - weekly roundup: {league_id, league_name, category: 'weekly_roundup', week}
 */

export interface PushNotificationData {
  type?: string;
  league_id?: string;
  league_name?: string;
  category?: string;
  outcome_id?: string;
  player_id?: string;
  player_name?: string;
  week?: number | string;
  /** Canonical web path of the exact screen (modules/notification_decider.py deep_link_for); routing here still uses category + ids. */
  url?: string;
  /** Batch id reported back via POST /v1/notifications/opened. */
  notification_id?: string;
  /** Fantasy Sim league alerts (modules/sim/league_alerts.py): the app screen and its parameters. */
  screen?: string;
  params?: Record<string, string>;
}

export type PushTapTarget =
  | { screen: 'PlayerDetail'; leagueId: string; leagueName: string; playerId: string; playerName: string }
  | { screen: 'Dashboard'; leagueId: string; leagueName: string }
  | { screen: 'Matchup'; leagueId: string; leagueName: string }
  | { screen: 'Waivers'; leagueId: string; leagueName: string }
  | { screen: 'Trades'; leagueId: string; leagueName: string }
  | { screen: 'News'; initialTab: 'league'; leagueId: string; leagueName: string; recapsTab: 'roundup' | 'recap'; week?: number }
  | { screen: 'NewsFeed'; leagueId: string; leagueName: string }
  | { screen: 'TradeHistory' }
  | { screen: 'SimLeagueAlert'; target: string; params: Record<string, string> }
  | { screen: 'GmGame' }
  | { screen: 'Basketball' }
  | null;

/** The only screens a Fantasy Sim league alert may open (a push cannot name any other). */
const SIM_ALERT_SCREENS = new Set(['SimLeagues', 'SimLeagueDetail', 'SimLeagueTrades', 'SimLeagueDraft', 'SimLeagueSeason', 'SimLobbyDetail', 'Friends']);

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function resolvePushTapTarget(data: unknown): PushTapTarget {
  if (!data || typeof data !== 'object') return null;
  const payload = data as PushNotificationData;
  const leagueId = str(payload.league_id);
  const leagueName = str(payload.league_name);

  // Trade follow-up ("Did this trade happen?") lands on Trade History, where
  // the pending outcome prompt lives. league_id is not needed for that.
  if (str(payload.type) === 'trade_outcome_followup' || str(payload.category) === 'trade_followup') {
    return { screen: 'TradeHistory' };
  }

  // Fantasy Sim friends league alerts (game played, trade offer, draft, someone joined) open the league screen they are about.
  if (str(payload.category) === 'sim_leagues') {
    const target = str(payload.screen);
    if (!SIM_ALERT_SCREENS.has(target)) return { screen: 'SimLeagueAlert', target: 'SimLeagues', params: {} };
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(payload.params ?? {})) if (typeof value === 'string') params[key] = value;
    return { screen: 'SimLeagueAlert', target, params };
  }

  // Fantasy Sim week-ready is league-free: it opens the Sim hub.
  if (str(payload.category) === 'sim_week_ready') return { screen: 'GmGame' };

  // Basketball alerts (pick voided, locks soon, week ready) are league-free: they open My week.
  if (['bb_pick_voided', 'bb_lock_soon', 'bb_week_ready'].includes(str(payload.category))) return { screen: 'Basketball' };

  // An injury push whose payload lost its player id still belongs on the news feed (never a silent Home landing).
  if (str(payload.category) === 'injury' && (!leagueId || !str(payload.player_id))) {
    return { screen: 'NewsFeed', leagueId, leagueName };
  }

  if (!leagueId) return null;

  // Lineup-lock reminders open Matchup (starters + kickoff state); waiver
  // reminders open Waivers. Checked before the player branch so neither is
  // hijacked by a player_id in the payload.
  const category = str(payload.category);
  if (category === 'lineup_lock') return { screen: 'Matchup', leagueId, leagueName };
  if (category === 'trade_deadline') return { screen: 'Trades', leagueId, leagueName };
  if (category === 'weekly_roundup') {
    const week = Number(payload.week);
    return {
      screen: 'News',
      initialTab: 'league',
      leagueId,
      leagueName,
      recapsTab: 'roundup',
      ...(Number.isInteger(week) && week > 0 ? { week } : {}),
    };
  }
  if (category === 'waiver_reminder' || category === 'waiver_steal') return { screen: 'Waivers', leagueId, leagueName };
  // "Week N recap is ready" opens the recap itself (News > My League), same screen the web link lands on.
  if (category === 'recap') return { screen: 'News', initialTab: 'league', leagueId, leagueName, recapsTab: 'recap' };

  const playerId = str(payload.player_id);
  if (playerId) {
    return { screen: 'PlayerDetail', leagueId, leagueName, playerId, playerName: str(payload.player_name) };
  }
  return { screen: 'Dashboard', leagueId, leagueName };
}
