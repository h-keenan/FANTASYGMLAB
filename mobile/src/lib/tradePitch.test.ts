// Run with: node --experimental-strip-types --test src/lib/tradePitch.test.ts
import test from "node:test";
import assert from "node:assert/strict";

import { buildPartnerPitch, partnerNeedPositions, tradeOfferText, type PitchAsset } from "./tradePitch.ts";

const eq = (actual: unknown, expected: unknown) => assert.deepEqual(actual, expected);
const player = (name: string, position: string, score: number): PitchAsset => ({ kind: "player", name, position, score });
const pick: PitchAsset = { kind: "pick", season: 2027, round: 3, score: 100 };

test("leads with what they get and lists only supported facts", () => {
  const pitch = buildPartnerPitch([player("Star WR", "WR", 5000), pick], [player("Meh WR", "WR", 3000)]);
  eq(pitch.headline, "Get Star WR and a 2027 Round 3 pick");
  eq(pitch.lines, ["Upgrade at WR: Star WR", "You gain 2,100 in value", "Adds a 2027 Round 3 pick"]);
});

test("a need the server named comes first and is not repeated as an upgrade", () => {
  const pitch = buildPartnerPitch([player("Sam Rivers", "RB", 1000)], [player("Jon Pike", "RB", 990)], "Fills their RB and TE hole · they're contending");
  eq(pitch.lines, ["Fills your need at RB: Sam Rivers", "Fair value both ways"]);
  eq(partnerNeedPositions("Light fit: no RB need · they're rebuilding"), []);
  eq(partnerNeedPositions(null), []);
});

test("never claims a value edge the other team does not have", () => {
  const { lines } = buildPartnerPitch([player("A", "QB", 1000)], [player("B", "RB", 3000)], "Light fit: no QB need");
  eq(lines, []);
});

test("long or bigger packages name one player and count the rest", () => {
  eq(buildPartnerPitch([player("Cole Hart", "WR", 1), player("Sam Rivers", "RB", 2)], []).headline, "Get Sam Rivers and Cole Hart");
  eq(buildPartnerPitch([player("Bartholomew Montgomery", "WR", 3), player("Maximilian Featherstone", "RB", 2)], []).headline, "Get Bartholomew Montgomery and 1 more");
  eq(buildPartnerPitch([player("A", "WR", 300), player("B", "RB", 200), pick], []).headline, "Get A and 2 more");
  eq(buildPartnerPitch([], []).headline, "Trade offer");
});

test("the text is the same offer, with none of the sender's own notes", () => {
  const text = tradeOfferText({ partnerName: "Harbor Foxes", send: [player("Sam Rivers", "RB", 1000)], receive: [player("Cole Hart", "WR", 1400)], partnerReason: "Fills their RB hole" });
  eq(text, "Trade offer for Harbor Foxes\nYou get: Sam Rivers\nYou send: Cole Hart\nFills your need at RB: Sam Rivers");
});
