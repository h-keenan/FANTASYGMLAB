import { describe, expect, it } from "vitest";

import { parseResume, resumeIndex, serializeResume } from "./onboardingResume";
import { stepsForPath } from "./onboardingFlow";

describe("onboardingResume", () => {
  it("round-trips the level answer and the card the person was on", () => {
    const raw = serializeResume("beginner", "roles");
    const resume = parseResume(raw, stepsForPath);
    expect(resume).toEqual({ path: "beginner", step: "roles" });
    expect(resumeIndex(resume!, stepsForPath)).toBe(4);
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
});
