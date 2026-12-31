import test from "node:test";
import assert from "node:assert/strict";

import {
  allAnswered,
  answersBody,
  importAnswers,
  importIntro,
  initialPicks,
  pickedKey,
  questionRows,
  readOnlyLine,
  resetChoice,
  settingRowView,
  shouldAskOnToday,
  thingsToCheckTitle,
  todayCardSentence,
  usableCheck,
  withPick,
  type SettingRow,
  type SettingsCheck,
} from "./leagueSettingsCheck.ts";

const rows: SettingRow[] = [
  { key: "league_type", label: "League type", question: "What kind of league is it?", value: "dynasty", value_label: "Dynasty", source: "guess", source_text: "Our guess", help: null,
    options: [{ value: "season", label: "One season" }, { value: "keeper", label: "Keeper" }, { value: "dynasty", label: "Dynasty" }] },
  { key: "points_per_catch", label: "Points per catch", question: "Points per catch?", value: 0.5, value_label: "Half", source: "read", source_text: "Read from MFL", help: null,
    options: [{ value: 0, label: "0" }, { value: 0.5, label: "Half" }, { value: 1, label: "1" }] },
  { key: "two_qbs", label: "Quarterbacks", question: "Can you start two QBs?", value: false, value_label: "1", source: "guess", source_text: "Our guess", help: "We read one QB spot.",
    options: [{ value: false, label: "No" }, { value: true, label: "Yes" }] },
  { key: "teams", label: "Teams", value: 12, value_label: "12", source: "read", source_text: "Read from MFL", options: null, help: null },
  { key: "starters", label: "Starters", value: 9, value_label: "9", source: "read", source_text: "Read from MFL", options: null, help: null },
];
const check: SettingsCheck = { ok: true, league_id: "L1", platform_label: "MFL", ask: true, needs: ["league_type", "points_per_catch", "two_qbs"], rows };


test("titles by count", () => {
    assert.equal(thingsToCheckTitle(1), "One thing to check");
    assert.equal(thingsToCheckTitle(2), "Two things to check");
    assert.equal(thingsToCheckTitle(4), "Four things to check");
    assert.equal(thingsToCheckTitle(0), "");
});
test("has one plain intro line without dashes", () => {
    assert.equal(importIntro("MFL"), "MFL did not tell us these. They change player values and trade advice.");
    assert.doesNotMatch(importIntro("MFL"), /[\u2013\u2014]/);
});
test("asks only about needed keys that have options", () => {
    assert.deepEqual(questionRows(check).map((row) => row.key), ["league_type", "points_per_catch", "two_qbs"]);
    assert.deepEqual(questionRows(null), []);
    assert.equal(shouldAskOnToday(check), true);
    assert.equal(shouldAskOnToday({ ...check, ask: false }), false);
    assert.equal(shouldAskOnToday({ ...check, needs: [] }), false);
});
test("preselects only a value that was read", () => {
    const picks = initialPicks(questionRows(check));
    assert.deepEqual(picks, { league_type: null, points_per_catch: 0.5, two_qbs: null });
});
test("works through a pick and builds the answers", () => {
    const asked = questionRows(check);
    let picks = initialPicks(asked);
    assert.equal(allAnswered(asked, picks), false);
    picks = withPick(picks, asked[0], "keeper");
    picks = withPick(picks, asked[2], "true");
    assert.equal(pickedKey(asked[2], picks), "true");
    assert.equal(allAnswered(asked, picks), true);
    assert.deepEqual(answersBody(asked, picks), { league_type: "keeper", points_per_catch: 0.5, two_qbs: true });
});
test("sends only given answers when the person is not sure", () => {
    const asked = questionRows(check);
    const picks = withPick({}, asked[0], "season");
    assert.deepEqual(importAnswers(asked, picks), { league_type: "season" });
    assert.equal(importAnswers(asked, {}), undefined);
});
test("ignores a pick that is not an option", () => {
    const asked = questionRows(check);
    assert.deepEqual(withPick({}, asked[0], "nope"), {});
});
test("reads back what was read and not asked", () => {
    assert.equal(readOnlyLine(check), "Read from MFL: 12 teams, 9 starters");
    // One quarterback read from the league must never come out as "No quarterbacks".
    assert.equal(readOnlyLine({ ...check, needs: [], rows: rows.map((row) => ({ ...row, source: 'read' as const })) }), 'Read from MFL: 12 teams, 9 starters');
    assert.equal(readOnlyLine({ ...check, rows: [] }), null);
});
test("treats anything but a full body as no check", () => {
    assert.equal(usableCheck(null), null);
    assert.equal(usableCheck({ ok: false }), null);
    assert.equal(usableCheck(check)?.rows.length, 5);
});
test("offers a way back only when the answer is the person's own", () => {
    assert.equal(resetChoice(rows[0], check), null);
    const mine = { ...rows[0], source: "you" as const };
    assert.equal(resetChoice(mine, check)?.label, "Use our guess");
    assert.equal(resetChoice({ ...mine, key: "teams" }, check)?.label, "Use what we read");
});
test("marks read-only rows as not changeable", () => {
    assert.equal(settingRowView(rows[3]).canChange, false);
    assert.partialDeepStrictEqual(settingRowView(rows[0]), { title: "League type", value: "Dynasty", source: "Our guess", canChange: true });
});
test('says what we are using in plain words', () => {
    const te = { ...rows[1], key: 'te_bonus', label: 'Tight end bonus', value: 0, value_label: 'None' };
    assert.equal(
      todayCardSentence({ ...check, needs: ['league_type', 'points_per_catch', 'te_bonus'], rows: [rows[0], rows[1], te] }),
      'MFL does not tell us everything. For now we are using a dynasty league, half a point per catch and no tight end bonus.',
    );
});
