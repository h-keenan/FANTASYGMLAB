import { describe, expect, it } from "vitest";

import { communityVerdictDetail } from "./communityTrades";
import { formatDelta } from "./gamesPresentation";
import { idpRowSummary } from "./idpPresentation";
import { matchupHeroView } from "./matchupView";
import { winPercent } from "./matchupPlanner";
import { clockFromStamp, formatSigned, plural, winChancePercent } from "./displayFormat";
import { vsAvgLine } from "./playoffSosView";

describe("displayFormat", () => {
  it("signs a change and never shows -0 or +0.0", () => {
    expect(formatSigned(4.24)).toBe("+4.2");
    expect(formatSigned(-1)).toBe("-1.0");
    expect(formatSigned(-0.03)).toBe("0.0");
    expect(formatSigned(0.04)).toBe("0.0");
    expect(formatSigned(-0.4, 0)).toBe("0");
    expect(formatSigned(0.3, 0)).toBe("0");
    expect(formatSigned(12.6, 0)).toBe("+13");
    expect(formatDelta(-0.03)).toBe("0.0");
  });
  it("counts with its noun, singular for exactly one", () => {
    expect(plural(1, "pick")).toBe("1 pick");
    expect(plural(0, "pick")).toBe("0 picks");
    expect(plural(2, "game")).toBe("2 games");
    expect(plural(1, "person entered", "people entered")).toBe("1 person entered");
  });
  it("keeps a game still to play between 1% and 99%, and shows the real number once it is over", () => {
    expect(winChancePercent(0.996)).toBe(99);
    expect(winChancePercent(0.004)).toBe(1);
    expect(winChancePercent(1)).toBe(99);
    expect(winChancePercent(0)).toBe(1);
    expect(winChancePercent(0.5)).toBe(50);
    expect(winChancePercent(1, true)).toBe(100);
    expect(winChancePercent(0, true)).toBe(0);
    expect(winChancePercent(null)).toBeNull();
    expect(winChancePercent(Number.NaN)).toBeNull();
  });
  it("is what the matchup hero, the planner, the SOS line and the IDP row read", () => {
    const hero = (winProbability: number, gameState: "pre" | "final") =>
      matchupHeroView({ myProjected: 100, opponentProjected: 90, winProbability, gameState, bestGain: null } as never).winChance;
    expect(hero(0.996, "pre")).toBe("Win chance 99%");
    expect(hero(1, "final")).toBe("Win chance 100%");
    expect(winPercent({ available: true, probability: 0.999 } as never)).toBe(99);
    expect(vsAvgLine(-0.02)).toBe("0.0% vs avg");
    expect(vsAvgLine(12.34)).toBe("+12.3% vs avg");
    expect(idpRowSummary({ stats: [{ key: "idp_por", value: -0.01 }] } as never).pointsOverReplacement).toBe("0.0");
    expect(communityVerdictDetail({ production: { avg_net_per_week: -0.02 }, value: { net_delta_pct: -0.4 } } as never)).toBe(
      "0.0 PPR pts/wk edge since the trade · 0% value trend edge",
    );
  });
});

describe("clockFromStamp", () => {
  it("turns the server's UTC stamp into a clock time and never a raw date", () => {
    const out = clockFromStamp("2027-01-01 15:18:21 UTC");
    expect(out).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    expect(clockFromStamp("2027-01-01T15:18:21.048Z")).toBe(out);
  });
  it("hands back what it cannot read and an empty line for nothing", () => {
    expect(clockFromStamp("soon")).toBe("soon");
    expect(clockFromStamp(null)).toBe("");
  });
});
