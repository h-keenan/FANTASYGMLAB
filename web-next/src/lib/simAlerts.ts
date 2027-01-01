// Fantasy Sim friends league alerts (server: modules/sim/league_alerts.py, switched on by SIM_ALERTS_ENABLED).
// A twin: web-next/src/lib/simAlerts.ts and mobile/src/lib/simAlerts.ts are byte-identical.

/** The settings key of the one on/off group. The server lists it only while the alerts are switched on. */
export const SIM_LEAGUES_CATEGORY = "sim_leagues";

/** The words of that group, the same on the website and in the app. */
export const SIM_LEAGUES_SETTING = {
  value: SIM_LEAGUES_CATEGORY,
  label: "Fantasy Sim leagues",
  description: "When your game is played or your season ends, you get a trade offer, a friend request or an invite, someone joins your league, or your draft is about to start",
} as const;

export interface SimAlertFields {
  sim_screen?: string | null;
  sim_params?: Record<string, string> | null;
  matched_player_id?: string | null;
  roster_relationship?: string | null;
}

export interface SimAlertTarget {
  screen: string;
  params: Record<string, string>;
}

/** The settings rows to show: the list as it is, plus the Fantasy Sim leagues group only when the server sent its key. */
export function withSimLeaguesSetting<T extends { value: string; label: string; description: string }>(
  rows: readonly T[],
  categories: Readonly<Record<string, boolean | undefined>> | null | undefined,
): T[] {
  const list = [...rows];
  if (categories && SIM_LEAGUES_CATEGORY in categories) list.push(SIM_LEAGUES_SETTING as unknown as T);
  return list;
}

/** Where a Fantasy Sim league alert opens in the app (null for any other alert). */
export function simAlertTarget(item: SimAlertFields): SimAlertTarget | null {
  if (!item.sim_screen) return null;
  return { screen: item.sim_screen, params: item.sim_params ?? {} };
}

/** Today's alerts list keeps news about a player on your roster, and every Fantasy Sim league alert. */
export function keepInRosterAlerts(item: SimAlertFields): boolean {
  return Boolean(item.sim_screen) || Boolean(item.matched_player_id && item.roster_relationship);
}
