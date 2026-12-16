import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.hoisted(() => vi.fn());
vi.mock("./analytics", () => ({ trackUse }));

import {
  noteSimStartSource,
  resetSimAnalytics,
  takeSimStartSource,
  trackSimSeasonFinishedOnce,
  trackSimStarted,
  trackSimWeekAdvanced,
} from "./simAnalytics";

describe("simAnalytics (feature_use sim_game)", () => {
  beforeEach(() => {
    trackUse.mockClear();
    resetSimAnalytics();
  });

  it("started carries only the source", () => {
    trackSimStarted("quickstart_link");
    expect(trackUse).toHaveBeenCalledWith("sim_game", "started", { props: { source_surface: "quickstart_link" } });
  });

  it("source: noted wins once, then quickstart deep link, else hub", () => {
    expect(takeSimStartSource(true)).toBe("quickstart_link");
    expect(takeSimStartSource(false)).toBe("hub");
    noteSimStartSource("onboarding_tab");
    expect(takeSimStartSource(true)).toBe("onboarding_tab");
    expect(takeSimStartSource(true)).toBe("quickstart_link");
  });

  it("week_advanced carries the week; junk is ignored", () => {
    trackSimWeekAdvanced(3);
    trackSimWeekAdvanced(Number.NaN);
    expect(trackUse).toHaveBeenCalledTimes(1);
    expect(trackUse).toHaveBeenCalledWith("sim_game", "week_advanced", { props: { week: 3 } });
  });

  it("season_finished fires once per game", () => {
    trackSimSeasonFinishedOnce("g1", 17);
    trackSimSeasonFinishedOnce("g1", 17);
    trackSimSeasonFinishedOnce("g2", 16);
    expect(trackUse.mock.calls.map((c) => [c[1], c[2].props.week])).toEqual([["season_finished", 17], ["season_finished", 16]]);
  });
});
