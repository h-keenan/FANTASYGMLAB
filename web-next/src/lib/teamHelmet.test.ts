import { describe, expect, it } from "vitest";

import { TEAM_BLOCK_COLORS } from "./teamBlockColors";
import { TEAM_TRIM_COLORS, teamHelmetColors } from "./teamHelmet";

describe("team helmets", () => {
  it("covers every team, and nothing we do not know", () => {
    expect(Object.keys(TEAM_TRIM_COLORS).sort()).toEqual(Object.keys(TEAM_BLOCK_COLORS).sort());
    expect(teamHelmetColors("jac")?.code).toBe("JAX");
    expect(teamHelmetColors("XYZ")).toBeNull();
  });
});
