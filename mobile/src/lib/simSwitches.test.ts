import assert from "node:assert/strict";
import { it } from "node:test";

import { readChatSwitch, readSimSwitches } from "./simSwitches.ts";

const off = async () => ({ ok: false, reason: "unavailable" });
const boom = async () => {
  throw new Error("404");
};

it("each switch is on only when its own read answers the way the page needs", async () => {
  const daily = async () => ({ ok: true, day: "2027-01-04", you: { status: "none" } }) as never;
  const gauntlet = async () => ({ ok: true, state: "none", rules: {} }) as never;
  assert.deepEqual(await readSimSwitches({ daily, gauntlet }), { daily: true, gauntlet: true });
  assert.deepEqual(await readSimSwitches({ daily, gauntlet: off as never }), { daily: true, gauntlet: false });
  assert.deepEqual(await readSimSwitches({ daily: off as never, gauntlet }), { daily: false, gauntlet: true });
});

it("a read that fails or answers unavailable is off, never an error", async () => {
  assert.deepEqual(await readSimSwitches({ daily: boom as never, gauntlet: boom as never }), { daily: false, gauntlet: false });
  assert.deepEqual(await readSimSwitches({ daily: off as never, gauntlet: off as never }), { daily: false, gauntlet: false });
});

it("a league's chat switch follows chat.available on its home answer", async () => {
  assert.equal(await readChatSwitch(async () => ({ ok: true, chat: { available: true } }) as never), true);
  assert.equal(await readChatSwitch(async () => ({ ok: true, chat: { available: false } }) as never), false);
  assert.equal(await readChatSwitch(async () => ({ ok: true }) as never), false);
  assert.equal(await readChatSwitch(boom as never), false);
});
