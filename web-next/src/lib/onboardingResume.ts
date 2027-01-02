/**
 * Where a person left the welcome cards, so closing them half-way and coming back picks up at that card with the level
 * answer already given (and not asked again). Pure: web and app (byte-identical twins) each keep the text in their own
 * storage. The record is dropped when the cards end (Finish, Skip or leaving for the practice season).
 */

export type ResumePath = "beginner" | "advanced" | null;

export interface OnboardingResume {
  path: ResumePath;
  step: string;
}

export function serializeResume(path: ResumePath, step: string): string {
  return JSON.stringify({ path, step } satisfies OnboardingResume);
}

/**
 * The saved position when it still makes sense: a known path and a step that exists on it. The first card is never a
 * resume point (starting there is the default), so a record for it reads as none.
 */
export function parseResume(
  raw: string | null | undefined,
  stepsFor: (path: ResumePath) => readonly string[],
  /** A step saved by an older build that no longer exists maps to the one that took its place. */
  alias: (path: ResumePath, step: string) => string = (_path, step) => step,
): OnboardingResume | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OnboardingResume>;
    const path = parsed.path ?? null;
    if (path !== null && path !== "beginner" && path !== "advanced") return null;
    if (typeof parsed.step !== "string") return null;
    const steps = stepsFor(path);
    const step = alias(path, parsed.step);
    if (!steps.includes(step) || steps.indexOf(step) === 0) return null;
    return { path, step };
  } catch {
    return null;
  }
}

export function resumeIndex(resume: OnboardingResume, stepsFor: (path: ResumePath) => readonly string[]): number {
  return Math.max(0, stepsFor(resume.path).indexOf(resume.step));
}
