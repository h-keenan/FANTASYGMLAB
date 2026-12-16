import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { normalizeExperienceLevel } from "./experienceCopy";
import { SIM_QUICKSTART_PATH } from "./connectFlow";
import {
  LEAGUE_PATH_STEPS,
  NEW_PATH_STEPS,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  PRACTICE_WEB_PATH,
  SKIP_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  eyebrowFor,
  findTeam,
  levelForPath,
  stepsForPath,
} from "./onboardingFlow";

describe("onboardingFlow (shared by web and mobile)", () => {
  it("only card 0 exists until a path is chosen; each path has its own cards", () => {
    expect(stepsForPath(null)).toEqual(["level"]);
    expect(stepsForPath("new")).toEqual(NEW_PATH_STEPS);
    expect(stepsForPath("league")).toEqual(LEAGUE_PATH_STEPS);
    expect(NEW_PATH_STEPS[0]).toBe("level");
    expect(LEAGUE_PATH_STEPS[0]).toBe("level");
  });

  it("maps paths onto EXISTING experience levels only", () => {
    expect(normalizeExperienceLevel(levelForPath("new"))).toBe("new_to_fantasy");
    expect(normalizeExperienceLevel(levelForPath("league"))).toBe("advanced");
    expect(bucketForPath("new")).toBe("new");
    expect(bucketForPath("league")).toBe("expert");
  });

  it("every step has copy, none with an em-dash", () => {
    for (const key of [...NEW_PATH_STEPS, ...LEAGUE_PATH_STEPS]) {
      const card = ONBOARDING_CARDS[key];
      expect(card.title.length).toBeGreaterThan(0);
      expect(JSON.stringify(card)).not.toContain("—");
    }
    expect(SKIP_LABEL).toBe("Skip");
    expect(eyebrowFor("how_points")).toBe("How fantasy works · 2 of 3");
  });

  it("lists the 32 NFL teams from the server vocabulary (modules/nfl_teams.py)", () => {
    const py = readFileSync(path.resolve(__dirname, "../../../modules/nfl_teams.py"), "utf8");
    const codes = /"(ARI [A-Z ]+)".split\(\)/.exec(py)![1].split(" ").sort();
    expect(NFL_TEAMS.map((t) => t.code).sort()).toEqual(codes);
    expect(NFL_TEAMS).toHaveLength(32);
  });

  it("finds teams by code only, and labels the continue button with the nickname", () => {
    expect(findTeam("kc")?.name).toBe("Kansas City Chiefs");
    expect(findTeam("XXX")).toBeNull();
    expect(continueWithTeamLabel("SF")).toBe("Continue with 49ers");
    expect(continueWithTeamLabel(null)).toBe("Continue");
  });

  it("practice goes to the existing quick-start path", () => {
    expect(PRACTICE_WEB_PATH).toBe(SIM_QUICKSTART_PATH);
  });
});
