import { describe, expect, it } from "vitest";

import { isActionableLineupIssue } from "./lineupLock";
import { lineupFlag } from "./myTeamCompact";
import { rosterAttentionItems } from "./statusHeader";

const base = { player_id: "d", name: "Doubt", position: "TE", team: "LV", tier: null, injury_label: "Doubtful", injury_status: "Doubtful", ruled_out: false, slot: "FLEX", game_started: false };

describe("doubtful starters", () => {
  it("count as a lineup hole before kickoff, never Questionable, never after kickoff", () => {
    expect(isActionableLineupIssue(base)).toBe(true);
    expect(rosterAttentionItems([base]).map((r) => r.name)).toEqual(["Doubt"]);
    expect(isActionableLineupIssue({ ...base, injury_status: "Questionable", injury_label: "Questionable" })).toBe(false);
    expect(isActionableLineupIssue({ ...base, game_started: true })).toBe(false);
  });
  it("shows the existing flag chip reading Doubtful", () => {
    expect(lineupFlag(base)).toBe("Doubtful");
    expect(lineupFlag({ ...base, injury_status: "Questionable", injury_label: "Questionable" })).toBeNull();
  });
});
