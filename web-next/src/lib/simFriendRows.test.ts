import { describe, expect, it } from "vitest";

import { draftOrderShort, friendRuleRows, friendSettingRows, ruleShortValue, settingShortValue, type LobbyRules } from "./simFriendRules";
import { LOBBY_RULES_AS_HOST, LOBBY_RULES_AS_MEMBER } from "./simFriendCommissionerFixtures";
import { LOBBY_TRADES_AS_MEMBER } from "./simFriendTradesFixtures";

const T = it;
const EQ = (a: unknown, b: unknown) => expect(a).toEqual(b);

describe("simFriendRows", () => {
T("a rule's short value comes from its current id, and an id this build does not know shows the server's own text", () => {
  EQ(ruleShortValue("playoff_teams", 6, "6 teams"), "6 teams");
  EQ(ruleShortValue("playoff_teams", 1, "x"), "1 team");
  EQ(ruleShortValue("trade_deadline", 10, "After week 10"), "After week 10");
  EQ(ruleShortValue("trade_deadline", "none", "No trade deadline"), "No deadline");
  EQ(ruleShortValue("trade_deadline", "weird", "Server words"), "Server words");
  EQ(ruleShortValue("trade_review", "none", "x"), "No review");
  EQ(ruleShortValue("trade_review", "commissioner", "x"), "Commissioner");
  EQ(ruleShortValue("trade_review", "panel", "A panel votes"), "A panel votes");
  EQ(ruleShortValue("waiver", "worst", "x"), "Worst record first");
  EQ(ruleShortValue("waiver", "rolling", "x"), "Rolling order");
  EQ(ruleShortValue("waiver", "bidding", "x"), "Bidding (FAAB)");
  EQ(ruleShortValue("waiver", "auction", "An auction"), "An auction");
  EQ(ruleShortValue("ai_takeover", true, "x"), "On");
  EQ(ruleShortValue("best_lineup", false, "x"), "Off");
  EQ(ruleShortValue("free_pickups", "maybe", "Server words"), "Server words");
  EQ(ruleShortValue("brand_new_rule", 3, "Brand new words"), "Brand new words");
});

T("friendRuleRows gives glyph, short name, short value and the server sentence only when it says more", () => {
  const rules = { ...(LOBBY_TRADES_AS_MEMBER.rules as LobbyRules), ai_takeover: { label: "AI GM takes over", current: true, text: "An AI GM plays for people who are away" }, best_lineup: { label: "Best lineup", current: false, text: "Lineups are not set for you" } };
  const rows = friendRuleRows(rules, LOBBY_TRADES_AS_MEMBER.members, ["draft", "draft_order"]);
  EQ(rows.map((r) => [r.key, r.label, r.value]), [
    ["playoff_teams", "Playoffs", "6 teams"],
    ["trade_deadline", "Trade deadline", "After week 8"],
    ["trade_review", "Trade review", "Commissioner"],
    ["ai_takeover", "AI cover", "On"],
    ["best_lineup", "Best lineup", "Off"],
  ]);
  EQ(rows[0].detail, "");  // the value already says all of it: nothing to open
  EQ(rows[2].detail, "The commissioner can approve or veto every trade");
  EQ(rows[3].detail, "An AI GM plays for people who are away");
  EQ(rows.map((r) => r.glyph), ["trophy", "gavel", "shield", "helmet", "bench"]);
});

T("friendRuleRows keeps the draft order for a league page and names the people for a set order", () => {
  const rows = friendRuleRows(LOBBY_RULES_AS_MEMBER.rules, LOBBY_RULES_AS_MEMBER.members);
  EQ(rows.map((r) => r.key), ["playoff_teams", "draft_order"]);
  EQ(rows[1].value, "Set by the commissioner");
  EQ(rows[1].detail, "Set by the commissioner: Blitz Bros, Sunday Crew, Hail Mary FC");
  EQ(friendRuleRows(undefined), []);
});

T("draftOrderShort says lot short, and names the people when the commissioner set the order", () => {
  EQ(draftOrderShort(LOBBY_RULES_AS_HOST.rules?.draft_order, LOBBY_RULES_AS_HOST.members), { value: "Drawn by lot", detail: "Drawn by lot when the league starts" });
  EQ(draftOrderShort(LOBBY_RULES_AS_MEMBER.rules?.draft_order, LOBBY_RULES_AS_MEMBER.members), { value: "Blitz Bros, Sunday Crew, Hail Mary FC", detail: "Set by the commissioner: Blitz Bros, Sunday Crew, Hail Mary FC" });
  EQ(draftOrderShort(undefined), { value: "", detail: "" });
  EQ(draftOrderShort({ current: "set", text: "Set by the commissioner", order: [] }, []).value, "Set by the commissioner");
});

T("league settings become short rows: teams, week and scoring first, the rest in All settings", () => {
  const view = { headline: "h", editable: false, current: { teams: 12, week_hours: 48, scoring: "half", bench: 6, te_premium: 0.5, superflex: true, mystery: "x" }, items: [
    { key: "teams", label: "Teams", text: "12 teams" },
    { key: "week_hours", label: "Week length", text: "48 hours (Standard)" },
    { key: "scoring", label: "Scoring", text: "Half PPR (half a point per catch)" },
    { key: "bench", label: "Bench", text: "6 bench spots" },
    { key: "te_premium", label: "Tight end bonus", text: "+0.5 per tight end catch" },
    { key: "superflex", label: "Superflex", text: "On: one starting spot can be a second quarterback" },
    { key: "mystery", label: "Mystery", text: "Server words for a setting this build does not know" },
  ] };
  const { main, rest } = friendSettingRows(view);
  EQ(main.map((r) => [r.label, r.value]), [["Teams", "12"], ["Week", "48 hours"], ["Scoring", "Half PPR"]]);
  EQ(main.map((r) => r.glyph), ["people", "calendar", "scoring"]);
  EQ(rest.map((r) => [r.label, r.value]), [["Bench", "6 spots"], ["Tight end bonus", "+0.5 a catch"], ["Superflex", "On"], ["Mystery", "Server words for a setting this build does not know"]]);
  EQ(rest[3].detail, "");  // the fallback IS the server text, so there is nothing more to open
  EQ(main[2].detail, "Half PPR (half a point per catch)");
  EQ(settingShortValue("scoring", "dynasty_ppr", "Server words"), "Server words");
  EQ(settingShortValue("teams", undefined, "12 teams"), "12 teams");
});
});
