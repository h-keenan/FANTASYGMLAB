import { describe, expect, it } from "vitest";

import type { InjuryImpactPlayer, TeamSnapshot } from "./api";
import { hasHealthContext, injuryImpactContextLine, teamHealthKeyInjuries, teamHealthTitle } from "./teamHealthView";

const snap = (over: Partial<TeamSnapshot>): TeamSnapshot => ({ health_flag: "", key_injuries_summary: "", top_injury_impact_summary: "", top_injury_impact_players: [], ...over }) as TeamSnapshot;
const player = (over: Partial<InjuryImpactPlayer>): InjuryImpactPlayer => ({ player_id: "1", name: "A", position: "WR", team: "KC", tier: "", injury_status: "Questionable", injury_level: "minor", roster_relevance: "starter", freshness_label: "current", player_value_score: 50, impact_contribution: 12, ...over });

describe("teamHealthView", () => {
  it("gates on players, key injuries or the fallback summary", () => {
    expect(hasHealthContext(null)).toBe(false);
    expect(hasHealthContext(snap({}))).toBe(false);
    expect(hasHealthContext(snap({ key_injuries_summary: " WR1 out " }))).toBe(true);
    expect(hasHealthContext(snap({ top_injury_impact_summary: "x" }))).toBe(true);
    expect(hasHealthContext(snap({ top_injury_impact_players: [player({})] }))).toBe(true);
  });
  it("titles and captions", () => {
    expect(teamHealthTitle(snap({}))).toBe("Health context");
    expect(teamHealthTitle(snap({ health_flag: "Thin at WR" }))).toBe("Thin at WR");
    expect(teamHealthKeyInjuries(snap({}))).toBe("");
    expect(teamHealthKeyInjuries(snap({ key_injuries_summary: "A (Out)" }))).toBe("Key injuries: A (Out)");
  });
  it("context line shows freshness only when stale", () => {
    expect(injuryImpactContextLine(player({}))).toBe("Questionable · starter · impact 12");
    expect(injuryImpactContextLine(player({ freshness_label: "stale", impact_contribution: null, injury_status: "" }))).toBe("minor · starter · stale");
  });
});
