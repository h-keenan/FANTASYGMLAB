import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

import { deltaDirection, formatDeltaValue, gradeBand } from "./colorMeaning";
import { TEAM_COLORS, TEAM_ROSE, teamColor } from "./teamColors";
import { PLAYER_TIER_LADDER, tierGemCount } from "./playerTier";

const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
const lightBlock = css.slice(css.indexOf(':root[data-theme="light"] {'));

function token(name: string, from = css): string | undefined {
  return new RegExp(`${name}:\\s*([^;]+);`).exec(from)?.[1].trim();
}

describe("colour with meaning", () => {
  it("bands letter grades on a green-to-slate ramp with no red band", () => {
    expect(["A+", "B-", "c", "D", "F", "x", null].map(gradeBand)).toEqual(["a", "b", "c", "d", "f", null, null]);
  });
  it("never fabricates a delta", () => {
    expect(deltaDirection(null)).toBeNull();
    expect(deltaDirection(undefined)).toBeNull();
    expect(deltaDirection(Number.NaN)).toBeNull();
    expect(deltaDirection(4)).toBe("up");
    expect(deltaDirection(-4)).toBe("down");
    expect(deltaDirection(0)).toBe("flat");
    expect(formatDeltaValue(14)).toBe("+14");
    expect(formatDeltaValue(-3)).toBe("−3");
    expect(formatDeltaValue(4.25, 1, "%")).toBe("+4.3%");
  });
  it("maps every red-primary team to the dusty rose-mauve and every team to a colour", () => {
    for (const t of ["KC", "ARI", "ATL", "TB", "SF", "WAS"]) expect(TEAM_COLORS[t]).toBe(TEAM_ROSE);
    expect(Object.keys(TEAM_COLORS)).toHaveLength(32);
    expect(teamColor("jac")).toBe(TEAM_COLORS.JAX);
    expect(teamColor("zzz")).not.toBe(TEAM_ROSE);
  });
  it("prints a gem count that falls as the tier falls", () => {
    const counts = PLAYER_TIER_LADDER.map((t) => tierGemCount(t.tierId));
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBe(4);
    expect(counts[counts.length - 1]).toBe(0);
  });
  it("defines explicit dark AND light values for every new token", () => {
    const names = ["tier-generational", "tier-elite", "tier-impact-starter", "tier-starter", "tier-contributor", "tier-committee-role", "tier-depth-developmental", "grade-a", "grade-b", "grade-c", "grade-d", "grade-f", "delta-up", "delta-down", "delta-flat", "cat-lineup", "cat-waivers", "cat-trades", "cat-news", "cat-playoffs", "cat-next-week"];
    for (const n of names) {
      const dark = token(`--color-${n}`);
      const light = token(`--color-${n}`, lightBlock);
      expect(dark, `dark ${n}`).toMatch(/^#[0-9a-f]{6}$/);
      expect(light, `light ${n}`).toMatch(/^#[0-9a-f]{6}$/);
      expect(light, `${n} light must differ from dark`).not.toBe(dark);
    }
  });
});
