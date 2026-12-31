import { describe, expect, it } from "vitest";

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
} from "./leagueSettingsCheck";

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

describe("leagueSettingsCheck", () => {
  it("titles by count", () => {
    expect(thingsToCheckTitle(1)).toBe("One thing to check");
    expect(thingsToCheckTitle(2)).toBe("Two things to check");
    expect(thingsToCheckTitle(4)).toBe("Four things to check");
    expect(thingsToCheckTitle(0)).toBe("");
  });
  it("has one plain intro line without dashes", () => {
    expect(importIntro("MFL")).toBe("MFL did not tell us these. They change player values and trade advice.");
    expect(importIntro("MFL")).not.toMatch(/[\u2013\u2014]/);
  });
  it("asks only about needed keys that have options", () => {
    expect(questionRows(check).map((row) => row.key)).toEqual(["league_type", "points_per_catch", "two_qbs"]);
    expect(questionRows(null)).toEqual([]);
    expect(shouldAskOnToday(check)).toBe(true);
    expect(shouldAskOnToday({ ...check, ask: false })).toBe(false);
    expect(shouldAskOnToday({ ...check, needs: [] })).toBe(false);
  });
  it("preselects only a value that was read", () => {
    const picks = initialPicks(questionRows(check));
    expect(picks).toEqual({ league_type: null, points_per_catch: 0.5, two_qbs: null });
  });
  it("works through a pick and builds the answers", () => {
    const asked = questionRows(check);
    let picks = initialPicks(asked);
    expect(allAnswered(asked, picks)).toBe(false);
    picks = withPick(picks, asked[0], "keeper");
    picks = withPick(picks, asked[2], "true");
    expect(pickedKey(asked[2], picks)).toBe("true");
    expect(allAnswered(asked, picks)).toBe(true);
    expect(answersBody(asked, picks)).toEqual({ league_type: "keeper", points_per_catch: 0.5, two_qbs: true });
  });
  it("sends only given answers when the person is not sure", () => {
    const asked = questionRows(check);
    const picks = withPick({}, asked[0], "season");
    expect(importAnswers(asked, picks)).toEqual({ league_type: "season" });
    expect(importAnswers(asked, {})).toBeUndefined();
  });
  it("ignores a pick that is not an option", () => {
    const asked = questionRows(check);
    expect(withPick({}, asked[0], "nope")).toEqual({});
  });
  it("reads back what was read and not asked", () => {
    expect(readOnlyLine(check)).toBe("Read from MFL: 12 teams, 9 starters");
    // One quarterback read from the league must never come out as "No quarterbacks".
    expect(readOnlyLine({ ...check, needs: [], rows: rows.map((row) => ({ ...row, source: "read" as const })) })).toBe("Read from MFL: 12 teams, 9 starters");
    expect(readOnlyLine({ ...check, rows: [] })).toBeNull();
  });
  it("treats anything but a full body as no check", () => {
    expect(usableCheck(null)).toBeNull();
    expect(usableCheck({ ok: false })).toBeNull();
    expect(usableCheck(check)?.rows.length).toBe(5);
  });
  it("offers a way back only when the answer is the person's own", () => {
    expect(resetChoice(rows[0], check)).toBeNull();
    const mine = { ...rows[0], source: "you" as const };
    expect(resetChoice(mine, check)?.label).toBe("Use our guess");
    expect(resetChoice({ ...mine, key: "teams" }, check)?.label).toBe("Use what we read");
  });
  it("marks read-only rows as not changeable", () => {
    expect(settingRowView(rows[3]).canChange).toBe(false);
    expect(settingRowView(rows[0])).toMatchObject({ title: "League type", value: "Dynasty", source: "Our guess", canChange: true });
  });
  it("says what we are using in plain words", () => {
    const te = { ...rows[1], key: "te_bonus", label: "Tight end bonus", value: 0, value_label: "None" };
    expect(todayCardSentence({ ...check, needs: ["league_type", "points_per_catch", "te_bonus"], rows: [rows[0], rows[1], te] })).toBe(
      "MFL does not tell us everything. For now we are using a dynasty league, half a point per catch and no tight end bonus.",
    );
    expect(todayCardSentence({ ...check, needs: ["points_per_catch"], rows: [{ ...rows[1], value: 1, value_label: "1" }] })).toContain("using 1 point per catch.");
  });
});
