import { describe, expect, it } from "vitest";

import { TRADE_HUB_PLAIN_INFO, playerQuickViewHelpLines, myTeamHelpLines, tradeHubInfoLines } from "./beginnerScreenHelp";
import { BEGINNER_HELP, experienceCopy } from "./experienceCopy";

const all = { value: true, overall: true, tier: true };

describe("beginnerScreenHelp", () => {
  it("shows My Team help for beginners and unanswered, nothing for advanced", () => {
    expect(myTeamHelpLines(experienceCopy("beginner"))).toEqual([BEGINNER_HELP.myTeamIntro, BEGINNER_HELP.myTeamValueTiers]);
    expect(myTeamHelpLines(experienceCopy("new_to_fantasy"))).toHaveLength(2);
    expect(myTeamHelpLines(experienceCopy(null))).toHaveLength(2);
    expect(myTeamHelpLines(experienceCopy("advanced"))).toEqual([]);
  });

  it("quick view help only covers figures that are shown", () => {
    const copy = experienceCopy("beginner");
    expect(playerQuickViewHelpLines(copy, all)).toEqual([BEGINNER_HELP.playerValue, BEGINNER_HELP.overallRating, BEGINNER_HELP.playerTier]);
    expect(playerQuickViewHelpLines(copy, { value: false, overall: true, tier: false })).toEqual([BEGINNER_HELP.overallRating]);
    expect(playerQuickViewHelpLines(experienceCopy("advanced"), all)).toEqual([]);
  });

  it("trade hub intro uses the idea intro without a posture sentence, the stance help with one", () => {
    expect(tradeHubInfoLines(experienceCopy("beginner"), null)).toEqual([BEGINNER_HELP.tradeHubIntro]);
    expect(tradeHubInfoLines(experienceCopy("beginner"), "You are competing.")).toEqual(["You are competing.", BEGINNER_HELP.tradeHubPosture]);
    expect(tradeHubInfoLines(experienceCopy("advanced"), "You are competing.")).toEqual(["You are competing."]);
    expect(tradeHubInfoLines(experienceCopy("advanced"), null)).toEqual([TRADE_HUB_PLAIN_INFO]);
  });
});
