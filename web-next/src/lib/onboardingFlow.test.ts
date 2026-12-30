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
  SPORT_CHOICES,
  SPORTS_SHOWN,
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
    expect(stepsForPath(null)).toEqual(["welcome", "sports", "level"]);
    expect(stepsForPath(null)).toEqual(PRE_LEVEL_STEPS);
    expect(stepsForPath("beginner")).toEqual(BEGINNER_STEPS);
    expect(stepsForPath("advanced")).toEqual(ADVANCED_STEPS);
  });

  it("beginners get the teaching cards and practice season, advanced users skip them; both end plans then connect", () => {
    expect(BEGINNER_STEPS).toEqual(["welcome", "sports", "level", "team", "roles", "how", "practice", "plans", "connect"]);
    expect(ADVANCED_STEPS).toEqual(["welcome", "sports", "level", "team", "plans", "connect"]);
  });

  it("maps the level answer onto EXISTING experience levels only (Beginner keeps the new_to_fantasy path)", () => {
    expect(normalizeExperienceLevel(levelForPath("beginner"))).toBe("new_to_fantasy");
    expect(normalizeExperienceLevel(levelForPath("advanced"))).toBe("advanced");
    expect(bucketForPath("beginner")).toBe("new");
    expect(bucketForPath("advanced")).toBe("expert");
    expect(LEVEL_CHOICES.map((c) => c.title)).toEqual(["Beginner", "Advanced"]);
  });

  it("only Football is live, and only live sports are shown", () => {
    expect(SPORT_CHOICES.filter((c) => c.live).map((c) => c.key)).toEqual(["football"]);
    expect(SPORT_CHOICES.length).toBeGreaterThan(1);
    expect(SPORTS_SHOWN.map((c) => c.key)).toEqual(["football"]);
    // The sports card is plain information while one sport is live. Adding a second live sport needs a real choice there
    // (and a title that says "pick"), so this fails until that is built.
    expect(SPORTS_SHOWN).toHaveLength(1);
    expect(ONBOARDING_CARDS.sports.body).toBe("Fantasy football, the NFL game.");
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
    for (const choice of LEVEL_CHOICES) expect(["sprout", "people"]).toContain(choice.icon);
  });
});
