import { describe, expect, it } from "vitest";

import { injuryChipKind, injuryChipView, injuryPanelView, weekRangesLabel } from "./injuryChip";
import type { InjuryRecordData } from "./playerDepthInjury";

const record: InjuryRecordData = {
  ok: true,
  current_season: 2026,
  current_season_tracked: true,
  current: { label: "Injured Reserve", status: "IR", severity: "out", unavailable: true, body_part: "Knee - ACL", practice: null, report: "Surgery", line: "Knee - ACL · IR" },
  current_season_snapshots: {
    missed_weeks: [10, 11, 12, 13, 14].map((week) => ({ week, status: "IR", body_part: "Knee - ACL" })),
    games_missed: 5,
    covered_weeks: [10, 11, 12, 13, 14],
    unknown_weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    expected_return: null,
  },
  seasons: [{ season: 2026, games_missed: 5, stints: [] }, { season: 2025, games_missed: 2, stints: [] }],
  career_games_missed: 7,
  since_season: 2021,
  method: "Method note.",
};

describe("injuryChipView", () => {
  it("is red for IR, PUP, Out and Doubtful and pulses", () => {
    for (const status of ["IR", "Injured Reserve", "PUP", "Out", "Doubtful"]) {
      const chip = injuryChipView({ status });
      expect(chip?.tone, status).toBe("danger");
      expect(chip?.pulse, status).toBe(true);
    }
  });
  it("is yellow and still for Questionable", () => {
    const chip = injuryChipView({ status: "Questionable" });
    expect(chip).toMatchObject({ tone: "warning", pulse: false, text: "Questionable" });
  });
  it("shows an unknown return as ? wks for IR and never invents one", () => {
    expect(injuryChipView({ status: "IR" })?.text).toBe("IR | ? wks");
    expect(injuryChipView({ status: "Out" })?.text).toBe("Out");
    expect(injuryChipView({ status: "IR", expectedReturn: "Wk 17" })?.text).toBe("IR | Wk 17");
  });
  it("has an accessible label with status and body part", () => {
    expect(injuryChipView({ status: "IR", bodyPart: "Knee - ACL" })?.ariaLabel).toBe("Injury: Injured reserve, Knee - ACL, return date unknown");
  });
  it("draws nothing for healthy, empty or non-injury statuses", () => {
    for (const status of [null, undefined, "", "Active", "Suspended", "SUS"]) expect(injuryChipView({ status })).toBeNull();
    expect(injuryChipKind("Healthy")).toBeNull();
  });
});

describe("weekRangesLabel", () => {
  it("compresses runs", () => {
    expect(weekRangesLabel([10, 11, 12, 14])).toBe("Wk 10-12, 14");
    expect(weekRangesLabel([])).toBe("");
  });
});

describe("injuryPanelView", () => {
  const chip = injuryChipView({ status: "IR" })!;
  it("lists snapshot weeks, unknown weeks as unknown, and ? for the return", () => {
    const view = injuryPanelView({ chip, record });
    expect(view.expectedReturn).toBe("?");
    expect(view.currentSeasonLine).toBe("5 games missed so far in 2026");
    expect(view.unknownWeeksLine).toBe("Not tracked: Wk 1-9 (unknown, not healthy)");
    expect(view.seasons[0]).toMatchObject({ label: "2026", games: "5 games", weeks: "Wk 10-14" });
    expect(view.seasons[1]).toMatchObject({ label: "2025", games: "2 games", weeks: null });
    expect(view.bodyPart).toBe("Knee - ACL");
    expect(view.careerLine).toBe("7 games missed in career");
  });
  it("never says zero games for an untracked season without snapshots", () => {
    const untracked: InjuryRecordData = { ...record, current_season_snapshots: undefined, current_season_tracked: false, seasons: [] };
    const view = injuryPanelView({ chip, record: untracked });
    expect(view.currentSeasonLine).toBe("2026 games not counted yet");
    expect(view.unknownWeeksLine).toBeNull();
  });
  it("works before the history loads", () => {
    const view = injuryPanelView({ chip, bodyPart: "Knee", record: undefined });
    expect(view).toMatchObject({ bodyPart: "Knee", currentSeasonLine: null, seasons: [], expectedReturn: "?", news: null });
  });
  it("carries the news headline only when one is given", () => {
    expect(injuryPanelView({ chip, record, news: { title: "Achane out for season", link: "https://x" } }).news).toEqual({ title: "Achane out for season", link: "https://x" });
    expect(injuryPanelView({ chip, record, news: { title: "  " } }).news).toBeNull();
  });
  it("uses no em-dashes", () => {
    expect(JSON.stringify(injuryPanelView({ chip, record }))).not.toContain("—");
  });
});
