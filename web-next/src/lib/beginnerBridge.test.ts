import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { createBridgeAnalytics } from "./beginnerBridgeAnalytics";
import {
  BRIDGE_CARD,
  SWITCH_OFFER_MAX_AGE_MS,
  SWITCH_PROMPT,
  bridgeCardSummary,
  bridgeMilestone,
  isBridgeAudience,
  showsBridgeCard,
  showsSwitchPrompt,
  switchOfferFresh,
} from "./beginnerBridge";

describe("bridgeMilestone", () => {
  it("waits until three weeks are finished", () => {
    expect(bridgeMilestone({ phase: "regular_season", week: 3 })).toBeNull();
    expect(bridgeMilestone({ phase: "regular_season", week: 4 })).toBe("week3");
    expect(bridgeMilestone(null)).toBeNull();
    expect(bridgeMilestone({})).toBeNull();
  });
  it("treats playoffs as past week 3 and a finished season as done", () => {
    expect(bridgeMilestone({ phase: "playoffs", week: 15 })).toBe("playoffs");
    for (const phase of ["complete", "offseason", "draft"]) expect(bridgeMilestone({ phase, week: 1 })).toBe("season_done");
  });
});

describe("audience", () => {
  it("is beginners only", () => {
    expect(isBridgeAudience("new_to_fantasy")).toBe(true);
    expect(isBridgeAudience("beginner")).toBe(true);
    expect(isBridgeAudience("advanced")).toBe(false);
    expect(isBridgeAudience(null)).toBe(false);
    expect(showsBridgeCard("beginner", null)).toBe(false);
    expect(showsBridgeCard("advanced", "week3")).toBe(false);
    expect(showsBridgeCard("beginner", "week3")).toBe(true);
  });
  it("offers the switch only to a beginner with a fresh connect who has not said no", () => {
    const now = 1_000_000_000;
    const stamp = String(now - 1000);
    expect(showsSwitchPrompt("beginner", stamp, false, now)).toBe(true);
    expect(showsSwitchPrompt("advanced", stamp, false, now)).toBe(false);
    expect(showsSwitchPrompt(null, stamp, false, now)).toBe(false);
    expect(showsSwitchPrompt("beginner", stamp, true, now)).toBe(false);
    expect(showsSwitchPrompt("beginner", null, false, now)).toBe(false);
    expect(switchOfferFresh(String(now - SWITCH_OFFER_MAX_AGE_MS - 1), now)).toBe(false);
    expect(switchOfferFresh("garbage", now)).toBe(false);
  });
});

describe("copy", () => {
  it("has no em-dashes and a summary per milestone", () => {
    const all = JSON.stringify([BRIDGE_CARD, SWITCH_PROMPT]);
    expect(all).not.toContain("—");
    expect(bridgeCardSummary("week3")).toBe(BRIDGE_CARD.summaryWeek3);
    expect(bridgeCardSummary("playoffs")).toBe(BRIDGE_CARD.summaryPlayoffs);
    expect(BRIDGE_CARD.summaryPlayoffs).not.toMatch(/3 weeks/);
    expect(bridgeCardSummary("season_done")).toBe(BRIDGE_CARD.summaryDone);
  });
});

describe("analytics", () => {
  it("sends fixed ids once per milestone and once per offer", () => {
    const track = vi.fn();
    const a = createBridgeAnalytics(track);
    a.trackBridgeCardViewed("week3");
    a.trackBridgeCardViewed("week3");
    a.trackBridgeCardViewed("season_done");
    a.trackBridgeCardTapped("week3");
    a.trackSwitchOffered("beginner");
    a.trackSwitchOffered("beginner");
    a.trackSwitchAccepted("beginner");
    a.trackSwitchDismissed("beginner");
    expect(track.mock.calls.map((c) => `${c[0]}:${c[1]}:${c[2].props.item_kind}`)).toEqual([
      "bridge_card:viewed:week3",
      "bridge_card:viewed:season_done",
      "bridge_card:tapped:week3",
      "experience_switch:offered:beginner",
      "experience_switch:accepted:beginner",
      "experience_switch:dismissed:beginner",
    ]);
  });
});

describe("twins", () => {
  it.each(["beginnerBridge.ts", "beginnerBridgeAnalytics.ts"])("%s is byte-identical with mobile", (file) => {
    const here = readFileSync(path.join(__dirname, file), "utf8");
    const twin = readFileSync(path.join(__dirname, "../../../mobile/src/lib", file), "utf8");
    expect(twin).toBe(here);
  });
});
