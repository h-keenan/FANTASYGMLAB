import { beforeEach, describe, expect, it, vi } from "vitest";

import { LANDING_CONNECT_PATH, LANDING_SIGNIN_PATH, landingEntryFromHash, landingEntryPath, rememberReturnPath, sendSignedOutVisitorToSignIn } from "./landingEntry";
import { consumeProtectedReturnPathForNewAccount, noteExplicitSignOut, noteSessionStarted, readProtectedReturnPath, returnPathNeedsNoLeague } from "./protectedRouteReturn";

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

  it("a page that needs a session remembers where the visitor was going, then sends them to sign in", () => {
    const replace = vi.fn();
    window.history.pushState({}, "", "/matchup/abc?name=Home");
    sendSignedOutVisitorToSignIn({ replace });
    expect(replace).toHaveBeenCalledWith(LANDING_SIGNIN_PATH);
    expect(readProtectedReturnPath(window.localStorage)).toBe("/matchup/abc?name=Home");
  });

  it("the page a deliberate sign-out happened on is not remembered, but a link opened afterwards is", () => {
    window.history.pushState({}, "", "/matchup/abc?name=Home");
    noteExplicitSignOut();
    rememberReturnPath();
    rememberReturnPath("/matchup/abc");
    expect(readProtectedReturnPath(window.localStorage)).toBeNull();
    rememberReturnPath("/join/ABC123");
    expect(readProtectedReturnPath(window.localStorage)).toBe("/join/ABC123");
    noteSessionStarted();
    rememberReturnPath("/matchup/abc");
    expect(readProtectedReturnPath(window.localStorage)).toBe("/matchup/abc");
  });

  it("an account with no leagues yet is only sent back to an invite, and only to a same-site path", () => {
    expect(returnPathNeedsNoLeague("/join/ABC123")).toBe(true);
    expect(returnPathNeedsNoLeague("/sim-lobby/XYZ")).toBe(true);
    expect(returnPathNeedsNoLeague("/friends/new")).toBe(true);
    expect(returnPathNeedsNoLeague("/matchup/abc")).toBe(false);
    expect(returnPathNeedsNoLeague("//evil.example/join/x")).toBe(false);
    rememberReturnPath("/join/ABC123");
    expect(consumeProtectedReturnPathForNewAccount()).toBe("/join/ABC123");
    expect(readProtectedReturnPath(window.localStorage)).toBeNull();
    rememberReturnPath("/matchup/abc");
    expect(consumeProtectedReturnPathForNewAccount()).toBeNull();
    expect(readProtectedReturnPath(window.localStorage)).toBe("/matchup/abc");
    window.localStorage.clear();
    rememberReturnPath("https://evil.example/join/x");
    expect(consumeProtectedReturnPathForNewAccount()).toBeNull();
  });
});
