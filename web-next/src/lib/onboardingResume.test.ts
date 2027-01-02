import { describe, expect, it } from "vitest";

import { parseResume, resumeIndex, serializeResume } from "./onboardingResume";
import { resumeStepAlias, stepsForPath } from "./onboardingFlow";

describe("onboardingResume", () => {
  it("round-trips the level answer and the card the person was on", () => {
    const raw = serializeResume("beginner", "how");
    const resume = parseResume(raw, stepsForPath);
    expect(resume).toEqual({ path: "beginner", step: "how" });
    expect(resumeIndex(resume!, stepsForPath)).toBe(3);
  });

  it("resumes before the level question with no answer yet", () => {
    expect(parseResume(serializeResume(null, "level"), stepsForPath)).toEqual({ path: null, step: "level" });
  });

  it("ignores a record that no longer fits: unknown path, a card the path does not have, the first card, junk", () => {
    expect(parseResume(serializeResume("advanced", "roles"), stepsForPath)).toBeNull();
    expect(parseResume(serializeResume("beginner", "welcome"), stepsForPath)).toBeNull();
    expect(parseResume('{"path":"expert","step":"team"}', stepsForPath)).toBeNull();
    expect(parseResume("not json", stepsForPath)).toBeNull();
    expect(parseResume(null, stepsForPath)).toBeNull();
  });

  it("a step from an older build moves to the one that replaced it; one nothing maps to reads as none", () => {
    const read = (path: "beginner" | "advanced", step: string) => parseResume(serializeResume(path, step), stepsForPath, resumeStepAlias);
    expect(read("beginner", "sports")).toEqual({ path: "beginner", step: "team" });
    expect(read("beginner", "roles")).toEqual({ path: "beginner", step: "how" });
    expect(read("beginner", "practice")).toEqual({ path: "beginner", step: "start" });
    expect(read("advanced", "team")).toEqual({ path: "advanced", step: "plans" });
    expect(read("advanced", "roles")).toBeNull();
    expect(read("beginner", "gone")).toBeNull();
  });
});
