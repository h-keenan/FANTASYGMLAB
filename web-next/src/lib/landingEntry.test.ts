import { beforeEach, describe, expect, it } from "vitest";

import { LANDING_CONNECT_PATH, LANDING_SIGNIN_PATH, landingEntryFromHash, landingEntryPath, rememberReturnPath } from "./landingEntry";
import { readProtectedReturnPath } from "./protectedRouteReturn";

describe("landing entry", () => {
  beforeEach(() => window.localStorage.clear());

  it("maps the two entry hashes both ways and ignores anything else", () => {
    expect(landingEntryPath("connect")).toBe(LANDING_CONNECT_PATH);
    expect(landingEntryPath("signin")).toBe(LANDING_SIGNIN_PATH);
    expect(landingEntryFromHash("#get-started")).toBe("connect");
    expect(landingEntryFromHash("#sign-in")).toBe("signin");
    expect(landingEntryFromHash("#faq")).toBeNull();
    expect(landingEntryFromHash("")).toBeNull();
  });

  it("remembers an explicit page, or the current one, so sign-in can come back to it", () => {
    rememberReturnPath("/join/ABC123");
    expect(readProtectedReturnPath(window.localStorage)).toBe("/join/ABC123");
    window.history.pushState({}, "", "/premium");
    rememberReturnPath();
    expect(readProtectedReturnPath(window.localStorage)).toBe("/premium");
  });
});
