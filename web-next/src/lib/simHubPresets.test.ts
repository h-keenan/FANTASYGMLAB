import { describe, expect, it } from "vitest";

import { simFreeSeasonLine, simGamePreviewLine, simModeNeedsPro, simSetupBody, type SimGameOptionsResponse } from "@/lib/simGame";
import { simHubEmptyHint, simHubGameName, simHubMode, simHubPresetChips, simHubPresets } from "@/lib/simHubPresets";

const withDynasty = {
  ok: true,
  reason: "",
  options: {
    mode: { values: ["redraft", "dynasty"], default: "redraft" },
    teams: { values: [12], default: 12 },
    scoring: { values: ["half"], default: "half" },
    difficulty: { values: ["easy", "normal", "hard"], default: "normal" },
    user_slot: { min: 1, max: 12, default: null },
    auto_lineup: { default: false },
    seasons: { values: [1, 2, 3, 4, 5], default: 5 },
  },
} as unknown as SimGameOptionsResponse;

describe("simHubPresets", () => {
  it("offers only Quick when dynasty is not playable", () => {
    const presets = simHubPresets(null);
    expect(presets.map((p) => p.id)).toEqual(["quick"]);
    expect(presets[0].state.mode).toBe("redraft");
  });

  it("offers Quick, Standard and Deep dynasty when dynasty is available, each a valid create body", () => {
    const presets = simHubPresets(withDynasty);
    expect(presets.map((p) => p.id)).toEqual(["quick", "standard", "deep"]);
    expect(simSetupBody(presets[0].state).mode).toBe("redraft");
    expect(simSetupBody(presets[1].state)).toMatchObject({ mode: "dynasty", seasons: 2 });
    expect(simSetupBody(presets[2].state)).toMatchObject({ mode: "dynasty", seasons: 5 });
    expect(presets[1].action).toBe("Start Standard game");
  });

  it("summarises a preset as chips and picks the first-timer or returning layout", () => {
    const chips = simHubPresetChips(simHubPresets(withDynasty)[1]);
    expect(chips).toContain("Dynasty, 2 seasons");
    expect(chips).toContain("Normal AI");
    expect(simHubMode(0)).toBe("first");
    expect(simHubMode(2)).toBe("returning");
  });

  it("names a saved game by its shape", () => {
    expect(simHubGameName({ settings: { teams: 10, mode: "dynasty" } })).toBe("Dynasty · 10 teams");
    expect(simHubGameName({ settings: {} })).toBe("Redraft · 12 teams");
  });
});

describe("simHubEmptyHint", () => {
  it("names every preset the sheet will show", () => {
    expect(simHubEmptyHint(simHubPresets(withDynasty))).toContain("Quick, Standard or Deep dynasty");
    expect(simHubEmptyHint(simHubPresets(null))).toContain("choose Quick.");
  });
});

describe("what Free can start, said before starting", () => {
  const modes = [
    { id: "redraft", label: "Redraft", available: true, requires_pro: false },
    { id: "dynasty", label: "Dynasty", available: true, requires_pro: true },
  ];
  const plan = { seasons: 1, games: 1, pro_games: 3 };
  const free = {
    ...withDynasty,
    is_premium: false,
    free_plan: plan,
    options: { ...withDynasty.options, mode: { values: ["redraft", "dynasty"], default: "redraft", modes } },
  } as unknown as SimGameOptionsResponse;
  const pro = { ...free, is_premium: true } as SimGameOptionsResponse;

  it("marks only the dynasty presets for a Free account", () => {
    expect(simHubPresets(free).map((p) => [p.id, p.pro])).toEqual([["quick", false], ["standard", true], ["deep", true]]);
    expect(simModeNeedsPro(free, "dynasty")).toBe(true);
    expect(simModeNeedsPro(free, "redraft")).toBe(false);
  });

  it("never marks anything for Pro or while the plan is not loaded", () => {
    expect(simHubPresets(pro).every((p) => !p.pro)).toBe(true);
    expect(simHubPresets({ ...free, is_premium: undefined } as SimGameOptionsResponse).every((p) => !p.pro)).toBe(true);
    expect(simFreeSeasonLine(pro)).toBeNull();
    expect(simFreeSeasonLine(null)).toBeNull();
  });

  it("says the free season in one short line, and that it is used once it is", () => {
    expect(simFreeSeasonLine(free)).toBe("Free: 1 season. Pro: dynasty, more seasons and up to 3 games.");
    expect(simFreeSeasonLine({ ...free, free_season_used: true } as SimGameOptionsResponse)).toBe("Your free season is used. Pro adds dynasty, more seasons and up to 3 games.");
  });

  it("a lapsed Pro game says where it paused and that nothing is lost, not that the free season is complete", () => {
    const line = simGamePreviewLine({ free_season: true, weeks_left: 0, paywall_week: 18, paywalled: true, paused: { season_no: 2, week: 4, offseason: false } });
    expect(line).toBe("Your Pro plan ended. This game is paused at season 2, week 4. Nothing is lost, and it continues with Pro.");
    expect(simGamePreviewLine({ free_season: true, weeks_left: 0, paywall_week: 18, paywalled: true, paused: { season_no: 2, week: 1, offseason: true } })).toContain("in the offseason after season 2");
    expect(simGamePreviewLine({ free_season: true, weeks_left: 0, paywall_week: 18, paywalled: true })).toBe("Your free season is complete. Go Pro for more seasons, dynasty and mid-season starts.");
  });
});
