import { describe, expect, it } from "vitest";

import { AUTH_OFFLINE_MESSAGE, continueWithEmail, plainAuthError, WRONG_PASSWORD_MESSAGE } from "./emailSignIn";

const bad = (message: string) => async () => ({ error: message });

// The app has the same cases in mobile/src/lib/emailSignIn.test.ts; the two files are byte-identical twins.
describe("continueWithEmail", () => {
  it("offline at sign-in never creates an account", async () => {
    let signUps = 0;
    const out = await continueWithEmail({ confirmNewAccount: () => true, email: "a@b.co", password: "x", signIn: bad("Failed to fetch"), signUp: async () => { signUps += 1; return { error: null, signedIn: true }; } });
    expect(out).toEqual({ kind: "error", message: AUTH_OFFLINE_MESSAGE });
    expect(signUps).toBe(0);
  });

  it("an existing account with a wrong password says so", async () => {
    const out = await continueWithEmail({ confirmNewAccount: () => true, email: "a@b.co", password: "x", signIn: bad("Invalid login credentials"), signUp: bad("An account with this email already exists. Try signing in instead.") });
    expect(out).toEqual({ kind: "error", message: WRONG_PASSWORD_MESSAGE });
  });

  it("asks for the age before anything is created, and only after a non-offline failure", async () => {
    let signUps = 0;
    let asked = 0;
    const signUp = async () => { signUps += 1; return { error: null, signedIn: true }; };
    let aged = false;
    const confirmNewAccount = () => { asked += 1; return aged; };
    expect(await continueWithEmail({ email: "a@b.co", password: "x", signIn: bad("Invalid login credentials"), signUp, confirmNewAccount })).toEqual({ kind: "confirm-new-account" });
    expect(signUps).toBe(0);
    aged = true;
    expect(await continueWithEmail({ email: "a@b.co", password: "x", signIn: bad("Invalid login credentials"), signUp, confirmNewAccount })).toEqual({ kind: "signed-in" });
    asked = 0;
    await continueWithEmail({ email: "a@b.co", password: "x", signIn: bad("Failed to fetch"), signUp, confirmNewAccount });
    expect(asked).toBe(0);
  });
});

describe("plainAuthError", () => {
  it("turns connection failures into plain words and leaves other text alone", () => {
    expect(plainAuthError("Load failed")).toBe(AUTH_OFFLINE_MESSAGE);
    expect(plainAuthError("Email rate limit exceeded")).toBe("Email rate limit exceeded");
    expect(plainAuthError(null)).toBeNull();
  });
});
