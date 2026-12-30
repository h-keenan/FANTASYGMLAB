import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { parseStoredSession, sessionToKeep } from "./sessionLookup.ts";

const saved = { access_token: "a", refresh_token: "r", user: { id: "u1" } };

test("a sign-in that could not be renewed keeps the person signed in; only a real sign-out ends it", () => {
  assert.equal(sessionToKeep({ event: null, found: null, stored: saved }), saved);
  assert.equal(sessionToKeep({ event: "INITIAL_SESSION", found: null, stored: saved }), saved);
  assert.equal(sessionToKeep({ event: "SIGNED_OUT", found: null, stored: saved }), null);
  assert.equal(sessionToKeep({ event: null, found: null, stored: null }), null);
  const fresh = { ...saved, access_token: "b" };
  assert.equal(sessionToKeep({ event: "TOKEN_REFRESHED", found: fresh, stored: saved }), fresh);
});

test("a saved sign-in that is missing or broken is no sign-in", () => {
  assert.deepEqual(parseStoredSession(JSON.stringify(saved)), saved);
  for (const raw of [null, "", "{", "null", JSON.stringify({ access_token: "a" }), JSON.stringify({ ...saved, user: {} })]) assert.equal(parseStoredSession(raw), null);
});

test("every sign-out in the app and on the website goes through signOutHere (this device only)", () => {
  const root = join(import.meta.dirname, "../../..");
  for (const name of ["mobile/src/context/AuthContext.tsx", "web-next/src/context/AuthContext.tsx", "web-next/src/components/ErrorState.tsx"]) {
    const src = readFileSync(join(root, name), "utf8");
    assert.match(src, /signOutHere\(\)/, name);
    assert.doesNotMatch(src, /auth\.signOut\(/, name);
  }
});
