import assert from "node:assert/strict";
import test from "node:test";
import { cautionDetail, cautionShareLine, verdictCautions } from "./tradeCautions.ts";

const glut = {
  code: "pick_glut",
  tag: "Trading proven value for picks you may not need",
  explanation: "You already hold 5 first- and second-round picks in the next two drafts.",
  softened: true,
  softened_from: "SMASH ACCEPT",
};

test("ignores missing or malformed cautions", () => {
  assert.deepEqual(verdictCautions(undefined), []);
  assert.deepEqual(verdictCautions({ cautions: [{ code: "x", tag: " ", explanation: "" }] }), []);
});

test("explains the softened label and builds the share line", () => {
  assert.match(cautionDetail(glut, "ACCEPT"), /from Smash Accept to Accept/);
  assert.equal(cautionShareLine({ cautions: [glut] }), "Trading proven value for picks you may not need.");
  assert.equal(cautionShareLine({}), "");
});

test("the untouchable note shows as its own line and never goes on a share card", () => {
  const untouchable = { code: 'untouchable_sent', tag: 'You marked Bench Runner untouchable', explanation: 'This trade sends a player on your untouchable list. The grade does not change.' };
  assert.equal(cautionShareLine({ cautions: [untouchable] }), '');
  assert.equal(cautionShareLine({ cautions: [glut, untouchable] }), 'Trading proven value for picks you may not need.');
  assert.equal(verdictCautions({ cautions: [untouchable] }).length, 1);
  assert.equal(cautionDetail(untouchable, 'ACCEPT'), untouchable.explanation);
});
