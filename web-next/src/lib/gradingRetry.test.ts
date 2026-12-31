import { describe, expect, it } from "vitest";
import { GRADING_LINE, GRADING_PAUSES_MS, gradingRetryPause, isSlowOrBusyError } from "./gradingRetry";

describe("gradingRetry", () => {
  it("treats a timeout, a dropped connection and a busy server as slow, not as a refusal", () => {
    expect(isSlowOrBusyError({ status: 0, message: "The request timed out. Check your connection and try again." })).toBe(true);
    expect(isSlowOrBusyError({ status: 503, code: "server_busy" })).toBe(true);
    expect(isSlowOrBusyError({ status: 502 })).toBe(true);
    expect(isSlowOrBusyError({ status: 504 })).toBe(true);
    expect(isSlowOrBusyError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
  });

  it("shows a real refusal at once", () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429, 500]) expect(isSlowOrBusyError({ status })).toBe(false);
    expect(isSlowOrBusyError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isSlowOrBusyError(null)).toBe(false);
    expect(isSlowOrBusyError("boom")).toBe(false);
  });

  it("waits longer each time, then stops", () => {
    const error = { status: 503, code: "server_busy" };
    const pauses = [0, 1, 2, 3].map((n) => gradingRetryPause(error, n));
    expect(pauses).toEqual([...GRADING_PAUSES_MS]);
    expect(pauses.every((p, i) => i === 0 || (p as number) > (pauses[i - 1] as number))).toBe(true);
    expect(gradingRetryPause(error, GRADING_PAUSES_MS.length)).toBeNull();
    expect(gradingRetryPause({ status: 404 }, 0)).toBeNull();
    expect(gradingRetryPause(error, -1)).toBeNull();
  });

  it("keeps the line short and plain", () => {
    expect(GRADING_LINE).toBe("Grading your season. This can take a few seconds.");
  });
});
