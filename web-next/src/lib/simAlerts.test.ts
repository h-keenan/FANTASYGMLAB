import { describe, expect, it } from "vitest";

import { keepInRosterAlerts, SIM_LEAGUES_SETTING, simAlertTarget, withSimLeaguesSetting } from "./simAlerts";

const rows = [{ value: "watch", label: "Watch items", description: "x" }];

describe("Fantasy Sim league alerts", () => {
  it("lists the group only when the server sent its key", () => {
    expect(withSimLeaguesSetting(rows, { watch: true })).toEqual(rows);
    expect(withSimLeaguesSetting(rows, null)).toEqual(rows);
    const listed = withSimLeaguesSetting(rows, { watch: true, sim_leagues: false });
    expect(listed).toHaveLength(2);
    expect(listed[1].label).toBe("Fantasy Sim leagues");
  });

  it("gives an alert an app target and keeps it in the Today list", () => {
    expect(simAlertTarget({ sim_screen: "SimLeagueDetail", sim_params: { id: "S1" } })).toEqual({ screen: "SimLeagueDetail", params: { id: "S1" } });
    expect(simAlertTarget({})).toBeNull();
    expect(keepInRosterAlerts({ sim_screen: "SimLeagueDetail" })).toBe(true);
    expect(keepInRosterAlerts({ matched_player_id: "p1", roster_relationship: "starter" })).toBe(true);
    expect(keepInRosterAlerts({ matched_player_id: null, roster_relationship: null })).toBe(false);
  });

  it("uses no em dash and no emoji", () => {
    expect(`${SIM_LEAGUES_SETTING.label} ${SIM_LEAGUES_SETTING.description}`).not.toMatch(/[—–\u{1F300}-\u{1FAFF}]/u);
  });
});
