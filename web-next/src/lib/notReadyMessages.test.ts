import { describe, expect, it } from "vitest";

import { matchupReasonMessage } from "./matchupPresentation";
import { myTeamReasonMessage } from "./myTeamPresentation";
import { notReadyReasonMessage, todayEmptyRosterCopy } from "./notReadyMessages";
import { tradeAnalyzerReasonMessage } from "./tradeAnalyzerPresentation";

describe("notReadyReasonMessage by platform", () => {
  it("says a failed league read as a read to try again, never as an empty roster", () => {
    expect(notReadyReasonMessage("league_not_found", { linkAccount: "x" })).toBe("We couldn't read this league just now. Try again.");
    expect(notReadyReasonMessage("league_not_found", { linkAccount: "x" }, "Yahoo")).toBe("We couldn't read this Yahoo league just now. Try again.");
    for (const message of [myTeamReasonMessage("league_not_found", "ESPN"), tradeAnalyzerReasonMessage("league_not_found", "MFL"), matchupReasonMessage("league_not_found", undefined, "Fleaflicker")]) {
      expect(message).toMatch(/couldn't read this .* league just now\. Try again\./);
      expect(message).not.toMatch(/empty/);
    }
  });

  it("words a lost team in the platform's own terms, with no Sleeper link to fix", () => {
    for (const reason of ["not_a_member_of_league", "espn_team_not_selected"]) {
      for (const message of [myTeamReasonMessage(reason, "MFL"), tradeAnalyzerReasonMessage(reason, "MFL"), matchupReasonMessage(reason, undefined, "MFL")]) {
        expect(message).toMatch(/this MFL league/);
        expect(message).not.toMatch(/Sleeper/);
      }
    }
    expect(myTeamReasonMessage("not_a_member_of_league")).toMatch(/Link your Sleeper account/);
    expect(matchupReasonMessage("not_a_member_of_league")).toMatch(/./);
  });
});

describe("a league Sleeper says no longer exists", () => {
  it("has its own honest sentence on every page, never the link-your-account one", () => {
    const sentence = "Sleeper says this league no longer exists.";
    expect(notReadyReasonMessage("league_deleted", { linkAccount: "x" })).toBe(sentence);
    for (const message of [myTeamReasonMessage("league_deleted"), tradeAnalyzerReasonMessage("league_deleted"), matchupReasonMessage("league_deleted")]) {
      expect(message).toBe(sentence);
    }
  });
});

describe("todayEmptyRosterCopy", () => {
  it("only a league before or during its draft says the draft may still be running", () => {
    for (const status of [undefined, null, "", "pre_draft", "drafting"]) expect(todayEmptyRosterCopy(status)).toMatch(/draft is still in progress/);
    for (const status of ["in_season", "complete"]) {
      const text = todayEmptyRosterCopy(status);
      expect(text).toMatch(/no players/);
      expect(text).not.toMatch(/draft|\u2014/);
    }
  });
});
