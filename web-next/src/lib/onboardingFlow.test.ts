import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { normalizeExperienceLevel } from "./experienceCopy";
import { SIM_QUICKSTART_PATH } from "./connectFlow";
import {
  FEATURE_SAMPLES,
  LEAGUE_PATH_STEPS,
  LEVEL_CHOICES,
  NEW_PATH_STEPS,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  PRACTICE_WEB_PATH,
  SAMPLE_DATA_LABEL,
  SKIP_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  eyebrowFor,
  featureAnchor,
  findTeam,
  levelForPath,
  stepAnchor,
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

describe("anchor line and replay samples", () => {
  it("anchors read in sentence case, never caps", () => {
    expect(stepAnchor(0, 8)).toBe("Step 1 of 8");
    expect(featureAnchor("Matchup", 2, 8)).toBe("Matchup, 3 of 8");
  });

  it("every feature has sample data without an em-dash, and sample rows say who they are", () => {
    for (const key of Object.keys(FEATURE_SAMPLES) as (keyof typeof FEATURE_SAMPLES)[]) {
      const sample = FEATURE_SAMPLES[key];
      expect(JSON.stringify(sample)).not.toContain("—");
      expect(sample.hero || sample.rows.length > 0).toBeTruthy();
    }
    expect(SAMPLE_DATA_LABEL).not.toContain("—");
  });

  it("every level choice carries an icon key", () => {
    for (const choice of LEVEL_CHOICES) expect(["sprout", "people"]).toContain(choice.icon);
  });
});
