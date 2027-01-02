import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { normalizeExperienceLevel } from "./experienceCopy";
import { SIM_QUICKSTART_PATH } from "./connectFlow";
import {
  FEATURE_SAMPLES,
  ADVANCED_STEPS,
  BEGINNER_STEPS,
  PRE_LEVEL_STEPS,
  HOW_SAMPLE,
  WELCOME_SAMPLE,
  progressFor,
  resumeStepAlias,
  LEVEL_CHOICES,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  PRACTICE_WEB_PATH,
  SAMPLE_DATA_LABEL,
  SKIP_LABEL,
  bucketForPath,
  continueWithTeamLabel,
  featureAnchor,
  findTeam,
  levelForPath,
  stepAnchor,
  stepsForPath,
} from "./onboardingFlow";

describe("onboardingFlow (shared by web and mobile)", () => {
  it("only the cards up to the level question exist until a path is chosen; each path has its own cards", () => {
    expect(stepsForPath(null)).toEqual(["welcome", "level"]);
    expect(stepsForPath(null)).toEqual(PRE_LEVEL_STEPS);
    expect(stepsForPath("beginner")).toEqual(BEGINNER_STEPS);
    expect(stepsForPath("advanced")).toEqual(ADVANCED_STEPS);
  });

  it("beginners pick a team, see one game become points, see plans, then choose where to start; advanced users go plans then connect", () => {
    expect(BEGINNER_STEPS).toEqual(["welcome", "level", "team", "how", "plans", "start", "connect"]);
    expect(ADVANCED_STEPS).toEqual(["welcome", "level", "plans", "connect"]);
    // Plans stay in sign-up right before the last step.
    expect(BEGINNER_STEPS.indexOf("plans")).toBe(BEGINNER_STEPS.indexOf("start") - 1);
    expect(ADVANCED_STEPS.indexOf("plans")).toBe(ADVANCED_STEPS.length - 2);
  });

  it("connect is a sub-step of start for a beginner (not counted) and the last step for an advanced person", () => {
    expect(progressFor("beginner", BEGINNER_STEPS, BEGINNER_STEPS.indexOf("start"))).toEqual({ value: 6, total: 6 });
    expect(progressFor("beginner", BEGINNER_STEPS, BEGINNER_STEPS.indexOf("connect"))).toEqual({ value: 6, total: 6 });
    expect(progressFor("advanced", ADVANCED_STEPS, ADVANCED_STEPS.indexOf("connect"))).toEqual({ value: 4, total: 4 });
    expect(progressFor(null, ["welcome", "level"], 1)).toEqual({ value: 2, total: null });
  });

  it("a saved step from an older build maps onto the step that replaced it", () => {
    expect(resumeStepAlias("beginner", "sports")).toBe("team");
    expect(resumeStepAlias("beginner", "roles")).toBe("how");
    expect(resumeStepAlias("beginner", "practice")).toBe("start");
    expect(resumeStepAlias("advanced", "team")).toBe("plans");
    expect(resumeStepAlias("beginner", "team")).toBe("team");
    expect(resumeStepAlias("beginner", "plans")).toBe("plans");
  });

  it("maps the level answer onto EXISTING experience levels only (Beginner keeps the new_to_fantasy path)", () => {
    expect(normalizeExperienceLevel(levelForPath("beginner"))).toBe("new_to_fantasy");
    expect(normalizeExperienceLevel(levelForPath("advanced"))).toBe("advanced");
    expect(bucketForPath("beginner")).toBe("new");
    expect(bucketForPath("advanced")).toBe("expert");
    expect(LEVEL_CHOICES.map((c) => c.title)).toEqual(["Beginner", "Advanced"]);
  });

  it("the samples are made up: the three invented players, labelled, and the points add up", () => {
    expect(WELCOME_SAMPLE.map((p) => p.name)).toEqual(["Cole Hart", "Miles Dorsey", "Tate Brennan"]);
    expect(HOW_SAMPLE.name).toBe("Cole Hart");
    const sum = HOW_SAMPLE.lines.reduce((n, l) => n + Number(l.points), 0);
    expect(sum.toFixed(1)).toBe(HOW_SAMPLE.total);
    expect(WELCOME_SAMPLE[0].points).toBe(HOW_SAMPLE.total);
    expect(JSON.stringify([WELCOME_SAMPLE, HOW_SAMPLE])).not.toContain("—");
  });

  it("every step has copy, none with an em-dash", () => {
    for (const key of BEGINNER_STEPS) {
      const card = ONBOARDING_CARDS[key];
      expect(card.title.length).toBeGreaterThan(0);
      expect(JSON.stringify(card)).not.toContain("—");
    }
    expect(SKIP_LABEL).toBe("Skip");
    expect(BEGINNER_STEPS.filter((k) => k === "how")).toHaveLength(1);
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
    expect(stepAnchor(0, null)).toBe("Step 1");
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
    for (const choice of LEVEL_CHOICES) expect(["sprout", "bars"]).toContain(choice.icon);
  });
});
