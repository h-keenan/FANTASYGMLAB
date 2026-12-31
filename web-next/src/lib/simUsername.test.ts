// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  CHECK_DELAY_MS,
  USERNAME_BUTTONS,
  canSave,
  cleanUsernameInput,
  createGate,
  createLatest,
  createUsernameSession,
  freeText,
  ideaNames,
  localView,
  meNeedsName,
  nextChangeText,
  shapeIssue,
  subtitleWith,
  usernameLabel,
  viewFromCheck,
  worthChecking,
} from "./simUsername.ts";

const me = (over = {}) => ({ ok: true, needs_username: true, ...over });

describe("the gate", () => {
  it("runs the action at once when no username is needed", async () => {
    let asked = 0;
    let ran = 0;
    const gate = createGate({ needsUsername: async () => false, ask: async () => (asked++, true) });
    const out = await gate(() => ++ran, USERNAME_BUTTONS.join);
    assert.deepEqual(out, { ran: true, value: 1 });
    assert.equal(asked, 0);
  });

  it("asks first when needed, then runs the action exactly once after saving, with the caller's label", async () => {
    const labels: string[] = [];
    let ran = 0;
    const gate = createGate({ needsUsername: async () => true, ask: async (l) => (labels.push(l), true) });
    const out = await gate(() => ++ran, USERNAME_BUTTONS.create);
    assert.equal(out.ran, true);
    assert.equal(ran, 1);
    assert.deepEqual(labels, ["Save and create"]);
  });

  it("somebody without an account creates one before the username, and closing that step cancels", async () => {
    const order: string[] = [];
    let made = true;
    const gate = createGate({
      needsAccount: () => true,
      askAccount: async () => (order.push("account"), made),
      needsUsername: async () => true,
      ask: async () => (order.push("username"), true),
    });
    await gate(() => order.push("join"), "Save and join");
    assert.deepEqual(order, ["account", "username", "join"]);
    order.length = 0;
    made = false;
    assert.deepEqual(await gate(() => order.push("join"), "Save and join"), { ran: false });
    assert.deepEqual(order, ["account"]);
  });

  it("closing the popup cancels the action quietly", async () => {
    let ran = 0;
    const gate = createGate({ needsUsername: async () => true, ask: async () => false });
    const out = await gate(() => ++ran, "Save and join");
    assert.deepEqual(out, { ran: false });
    assert.equal(ran, 0);
  });

  it("goes ahead when the username service fails", async () => {
    let ran = 0;
    const gate = createGate({ needsUsername: async () => { throw new Error("down"); }, ask: async () => false });
    assert.equal((await gate(() => ++ran, "Save and join")).ran, true);
    assert.equal(ran, 1);
  });

  it("goes ahead when the popup cannot open", async () => {
    let ran = 0;
    const gate = createGate({ needsUsername: async () => true, ask: async () => { throw new Error("no popup"); } });
    assert.equal((await gate(() => ++ran, "Save and join")).ran, true);
    assert.equal(ran, 1);
  });

  it("an action that fails shows its own error: the gate does not swallow it", async () => {
    const gate = createGate({ needsUsername: async () => true, ask: async () => true });
    await assert.rejects(() => gate(async () => { throw new Error("league full"); }, "Save and join"), /league full/);
  });
});

describe("the session", () => {
  it("flag off or service down (null) never asks, and is not asked again for a minute", async () => {
    let calls = 0;
    let t = 1000;
    const s = createUsernameSession(async () => (calls++, null), () => t);
    assert.equal(await s.needs(), false);
    assert.equal(await s.needs(), false);
    assert.equal(calls, 1);
    t += 61_000;
    assert.equal(await s.needs(), false);
    assert.equal(calls, 2);
  });

  it("a person with a name is remembered for good", async () => {
    let calls = 0;
    const s = createUsernameSession(async () => (calls++, me({ needs_username: false })));
    assert.equal(await s.needs(), false);
    assert.equal(await s.needs(), false);
    assert.equal(calls, 1);
  });

  it("a person who needs a name is asked every time until they save one", async () => {
    let calls = 0;
    const s = createUsernameSession(async () => (calls++, me()));
    assert.equal(await s.needs(), true);
    assert.equal(await s.needs(), true);
    s.saved();
    assert.equal(await s.needs(), false);
    assert.equal(calls, 2);
  });

  it("nobody signed in is not 'service off': the next ask is a real one", async () => {
    let signedIn = false;
    let calls = 0;
    const s = createUsernameSession(async () => (calls++, signedIn ? me() : { ok: false, reason: "no_session" }));
    assert.equal(await s.needs(), false);
    assert.equal(await s.needs(), false);
    signedIn = true;
    assert.equal(await s.needs(), true);
    assert.equal(calls, 3);
  });

  it("an answer for the account that was just left is dropped and asked again for the new one", async () => {
    let calls = 0;
    const s: ReturnType<typeof createUsernameSession> = createUsernameSession(async () => {
      calls += 1;
      if (calls === 1) {
        s.reset();
        return me({ needs_username: false });
      }
      return me();
    });
    assert.equal(await s.needs(), true);
    assert.equal(calls, 2);
  });

  it("a throwing fetch counts as down", async () => {
    const s = createUsernameSession(async () => { throw new Error("x"); });
    assert.equal(await s.needs(), false);
  });
});

describe("stale checks", () => {
  it("only the newest answer counts", () => {
    const latest = createLatest();
    const a = latest.begin();
    const b = latest.begin();
    assert.equal(latest.isCurrent(a), false);
    assert.equal(latest.isCurrent(b), true);
  });

  it("typing again or closing cancels what is still on its way", () => {
    const latest = createLatest();
    const a = latest.begin();
    latest.cancel();
    assert.equal(latest.isCurrent(a), false);
  });

  it("waits about 400 ms after typing stops", () => {
    assert.equal(CHECK_DELAY_MS, 400);
  });
});

describe("what the field says", () => {
  it("nothing for an empty field, a plain shape message for a bad one, and waiting for a good one", () => {
    assert.equal(localView("").kind, "idle");
    assert.equal(localView("9lives").kind, "invalid");
    assert.equal(localView("a b").kind, "invalid");
    assert.equal(localView("ab_").kind, "invalid");
    assert.equal(localView("a__b").kind, "invalid");
    assert.equal(localView("Maple_Ridge").kind, "waiting");
  });

  it("does not send names the shape rules already refuse, or ones under 3 characters", () => {
    assert.equal(worthChecking("ab"), false);
    assert.equal(worthChecking("a_b_"), false);
    assert.equal(worthChecking("x".repeat(16)), false);
    assert.equal(worthChecking("mapleridge"), true);
  });

  it("free reads as @name is free", () => {
    const v = viewFromCheck("MapleRidge", { ok: true, available: true, username: "MapleRidge" });
    assert.equal(v.kind, "free");
    assert.equal(v.message, "@MapleRidge is free");
    assert.equal(freeText("a_b"), "@a_b is free");
  });

  it("taken carries the server's message and up to three ideas", () => {
    const v = viewFromCheck("x", { ok: true, available: false, reason: "taken", message: "That name is taken.", suggestions: ["a", "b", "c", "d"] });
    assert.equal(v.kind, "taken");
    assert.deepEqual(v.suggestions, ["a", "b", "c"]);
    assert.equal(v.message, "That name is taken.");
  });

  it("any other refusal shows the server's plain message", () => {
    const v = viewFromCheck("x", { ok: true, available: false, reason: "not_allowed", message: "That name can't be used. Please pick another." });
    assert.equal(v.kind, "invalid");
    assert.equal(v.message, "That name can't be used. Please pick another.");
  });

  it("a missing answer or an unavailable service is not an error and still lets the person save", () => {
    assert.equal(viewFromCheck("mapleridge", null).kind, "unavailable");
    assert.equal(viewFromCheck("mapleridge", { ok: false, reason: "unavailable" }).kind, "unavailable");
    assert.equal(canSave("mapleridge", viewFromCheck("mapleridge", null)), true);
  });

  it("Save needs a good shape and a free (or unchecked) name", () => {
    const free = viewFromCheck("mapleridge", { ok: true, available: true });
    const taken = viewFromCheck("mapleridge", { ok: true, available: false, reason: "taken" });
    assert.equal(canSave("mapleridge", free), true);
    assert.equal(canSave("mapleridge", taken), false);
    assert.equal(canSave("mapleridge", localView("mapleridge")), false);
    assert.equal(canSave("ab", free), false);
  });

  it("an @ typed in front is dropped", () => {
    assert.equal(cleanUsernameInput("  @@Maple "), "Maple");
    assert.equal(shapeIssue("Maple_Ridge"), null);
  });

  it("ideas are three names, and none when the answer failed", () => {
    assert.deepEqual(ideaNames({ ok: true, suggestions: ["a", "b", "c", "d"] }), ["a", "b", "c"]);
    assert.deepEqual(ideaNames({ ok: false, suggestions: ["a"] }), []);
    assert.deepEqual(ideaNames(null), []);
  });
});

describe("where it shows", () => {
  it("@name, Player for a hidden name, nothing when there is none", () => {
    assert.equal(usernameLabel("MapleRidge"), "@MapleRidge");
    assert.equal(usernameLabel("Player"), "Player");
    assert.equal(usernameLabel(undefined), "");
  });

  it("a row's second line puts the username first and leaves the rest as it was", () => {
    assert.equal(subtitleWith("MapleRidge", "You"), "@MapleRidge · You");
    assert.equal(subtitleWith("MapleRidge"), "@MapleRidge");
    assert.equal(subtitleWith(undefined, "You"), "You");
    assert.equal(subtitleWith(undefined, undefined), undefined);
    assert.equal(subtitleWith(undefined, ""), undefined);
  });

  it("says when the name can be changed next, in UTC so the day never shifts", () => {
    assert.equal(nextChangeText(me({ can_change_at: "2027-03-31T23:30:00Z" }), "en-US"), "You can change it again on Mar 31.");
    assert.equal(nextChangeText(me({ can_change_at: null })), null);
    assert.equal(nextChangeText(me({ can_change_at: "nonsense" })), null);
    assert.equal(nextChangeText(null), null);
  });

  it("only a good answer that says needs_username asks", () => {
    assert.equal(meNeedsName(me()), true);
    assert.equal(meNeedsName(me({ needs_username: false })), false);
    assert.equal(meNeedsName({ ok: false, needs_username: true }), false);
    assert.equal(meNeedsName(null), false);
  });
});

describe("one press, one action", () => {
  it("a second tap while the first is still being looked at does nothing", async () => {
    let answer: (needed: boolean) => void = () => undefined;
    let ran = 0;
    const gate = createGate({ needsUsername: () => new Promise((r) => (answer = r)), ask: async () => true });
    const first = gate(() => ++ran, "Save and join");
    assert.deepEqual(await gate(() => ++ran, "Save and join"), { ran: false });
    answer(false);
    assert.equal((await first).ran, true);
    assert.equal(ran, 1);
    const next = gate(() => ++ran, "Save and join");
    answer(false);
    await next;
    assert.equal(ran, 2);
  });

  it("closing the popup frees the button for the next tap", async () => {
    let ran = 0;
    let save = false;
    const gate = createGate({ needsUsername: async () => true, ask: async () => save });
    assert.equal((await gate(() => ++ran, "Save and join")).ran, false);
    save = true;
    assert.equal((await gate(() => ++ran, "Save and join")).ran, true);
    assert.equal(ran, 1);
  });

  it("a slow username service never holds the action up", async () => {
    let ran = 0;
    const gate = createGate({ needsUsername: () => new Promise(() => undefined), ask: async () => false }, 5);
    assert.equal((await gate(() => ++ran, "Save and join")).ran, true);
    assert.equal(ran, 1);
  });

  it("too many checks leave the Save button usable", () => {
    const view = viewFromCheck("MapleRidge", { ok: false, reason: "rate_limited" });
    assert.equal(canSave("MapleRidge", view), true);
  });
});
