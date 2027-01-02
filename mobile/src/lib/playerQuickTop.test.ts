import assert from "node:assert/strict";
import { test } from "node:test";

import { adviceDisplay, nextGameNumber, overviewLine, projectedNumber, quickAdvice, quickLabelParts, simAdviceSentence, valueLabelWithRank, type QuickWeek } from "./playerQuickTop.ts";

const week = (over: Partial<QuickWeek> = {}): QuickWeek => ({ week: 10, opponent: "SEA", is_home: true, played: false, bye: false, opponent_defense_tier: "weak", projection: { status: "ok", point_estimate: 17.44 }, ...over });

test("reads the first unplayed week with the defense tier in words", () => {
  const weeks = [week({ week: 8, played: true }), week({ week: 11, opponent: "DEN", is_home: false, opponent_defense_tier: "tough" }), week()];
  assert.partialDeepStrictEqual(nextGameNumber(weeks), { value: "vs SEA", sub: "Wk 10 · soft" });
  assert.partialDeepStrictEqual(nextGameNumber(weeks.filter((w) => w.week !== 10)), { value: "@ DEN", sub: "Wk 11 · tough" });
});
test("says BYE on a bye week and keeps a bye week when the schedule is missing", () => {
  assert.partialDeepStrictEqual(nextGameNumber([week({ bye: true, opponent: null })]), { value: "BYE", sub: "Wk 10" });
  assert.partialDeepStrictEqual(nextGameNumber(null, 9), { value: "—", sub: "Bye wk 9" });
  assert.partialDeepStrictEqual(nextGameNumber([], null), { value: "—", sub: null });
});
test("leaves the tier off when the answer has none", () => {
  assert.equal(nextGameNumber([week({ opponent_defense_tier: null })]).sub, "Wk 10");
});
test("projects the same next game, to one decimal, and never invents one", () => {
  assert.partialDeepStrictEqual(projectedNumber([week()]), { value: "17.4" });
  assert.equal(projectedNumber([week({ projection: { status: "bye_week", point_estimate: null } })]).value, "—");
  assert.equal(projectedNumber([week({ projection: null })]).value, "—");
  assert.equal(projectedNumber(null).value, "—");
});
test("adds the overall rank to the value label", () => {
  assert.equal(valueLabelWithRank("Value", 6), "Value · #6");
  assert.equal(valueLabelWithRank("Value", null), "Value");
  assert.equal(valueLabelWithRank("Value", 0), "Value");
});

test("is the trimmed server sentence, or nothing", () => {
  assert.equal(quickAdvice("  A locked-in WR1  \n on a passing offense. "), "A locked-in WR1 on a passing offense.");
  assert.equal(quickAdvice("   "), null);
  assert.equal(quickAdvice(null), null);
  assert.equal(quickAdvice(undefined), null);
});
test("is one line with a fade at half height and whole when pulled up (the tab bar must stay on a 667 high phone)", () => {
  const s = "A useful starter at RB2 while his hamstring is checked; check his status before kickoff.";
  assert.deepEqual(adviceDisplay("peek", s), { lines: 1, fade: true });
  assert.deepEqual(adviceDisplay("full", s), { lines: "all", fade: false });
});
test("shows no sentence when there is none", () => {
  assert.equal(adviceDisplay("peek", null), null);
  assert.equal(adviceDisplay("full", "  "), null);
  assert.equal(adviceDisplay("full", undefined), null);
});
test("builds the Fantasy Sim sentence only from what the answer holds", () => {
  assert.equal(simAdviceSentence({ status: "healthy", projection: 20.84 }), "Healthy and projected for 20.8 this week.");
  assert.equal(simAdviceSentence({ status: "out", out_weeks: 3, projection: 0 }), "Out for 3 weeks, so he scores nothing until he is back.");
  assert.equal(simAdviceSentence({ status: "out", out_weeks: 1 }), "Out for 1 week, so he scores nothing until he is back.");
  assert.equal(simAdviceSentence({ status: "out", out_weeks: 0 }), "Out this week, so he scores nothing.");
  assert.equal(simAdviceSentence({ status: "bye", next_projection: 12.25 }), "On a bye this week. Next game he is projected for 12.3.");
  assert.equal(simAdviceSentence({ projection_note: "bye" }), "On a bye this week, so he scores nothing.");
  assert.equal(simAdviceSentence({ status: "healthy", projection: 0 }), null);
  assert.equal(simAdviceSentence({}), null);
});
test("never writes an em-dash", () => {
  const all = [simAdviceSentence({ status: "out", out_weeks: 2 }), simAdviceSentence({ status: "bye", next_projection: 5 }), simAdviceSentence({ status: "healthy", projection: 9 })];
  for (const s of all) assert.ok(!String(s).includes("—"));
});

test("shows three facts and counts the rest", () => {
  assert.deepEqual(overviewLine(["Elite tier", "Workhorse", "On Lakeside Dynasty", "Rising", "Rookie"]), { parts: ["Elite tier", "Workhorse", "On Lakeside Dynasty"], more: 2 });
});
test("drops blanks and repeats", () => {
  assert.deepEqual(overviewLine([null, "Elite tier", " ", "elite tier", false, undefined]), { parts: ["Elite tier"], more: 0 });
  assert.deepEqual(overviewLine([]), { parts: [], more: 0 });
});

test('quickLabelParts splits a caption at its dot and trims', () => {
  assert.deepEqual(quickLabelParts('Wk 10 · soft'), ['Wk 10', 'soft']);
  assert.deepEqual(quickLabelParts('Value · #6'), ['Value', '#6']);
});

test('quickLabelParts keeps a caption without a dot whole and drops empty parts', () => {
  assert.deepEqual(quickLabelParts('Rest of season'), ['Rest of season']);
  assert.deepEqual(quickLabelParts('Projected · '), ['Projected']);
});
