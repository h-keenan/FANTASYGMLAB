import { describe, expect, it } from "vitest";

import type { TradeAsset, TradeVerdict } from "@/lib/api";

import { buildAnalyzerIdea, ideaPitch } from "./analyzerShare";

const verdict = {
  band: "Fair",
  ui_verdict: "COUNTER",
  confidence: "Medium",
  rationale: "Roughly even on value.",
  value_summary: "",
  roster_summary: "",
  strategy_summary: "",
  risk_summary: "",
  counter_guidance: "",
  fit_total: 0,
  value_delta: -274,
  tone: "counter",
} as TradeVerdict;

const player = (over: Partial<TradeAsset>): TradeAsset => ({ asset_type: "player", player_id: "1", name: "P", position: "QB", team: "ARI", score: 1000, ...over });
const pick = (over: Partial<TradeAsset> = {}): TradeAsset => ({ asset_type: "pick", label: "2028 Round 1", season: "2028", round: "1", score: 900, ...over });

describe("buildAnalyzerIdea", () => {
  it("fills the trade card from the on-screen analysis only", () => {
    const send = [player({ player_id: "1", score: 4400 }), pick()];
    const receive = [player({ player_id: "2", position: "WR", score: 3000 })];
    const idea = buildAnalyzerIdea({ sendAssets: send, receiveAssets: receive, verdict, partnerName: "Rival GM", partnerAvatarUrl: "https://sleepercdn.com/avatars/a" });
    expect(idea.partner_team_name).toBe("Rival GM");
    expect(idea.partner_team_avatar_url).toBe("https://sleepercdn.com/avatars/a");
    expect(idea.send_score).toBe(5300);
    expect(idea.receive_score).toBe(3000);
    expect(idea.package.send).toBe(send);
    expect(idea.package.receive).toBe(receive);
    expect(idea.value_edge_band).toBe("Fair");
    expect(idea.trade_gain).toBe(-274);
    expect(idea.confidence_label).toBe("Medium");
  });

  it("names the partner generically when All Teams is selected", () => {
    const idea = buildAnalyzerIdea({ sendAssets: [player({})], receiveAssets: [player({ player_id: "2" })], verdict, partnerName: "" });
    expect(idea.partner_team_name).toBe("Trade partner");
    expect(idea.partner_team_avatar_url).toBeNull();
  });
});

describe("ideaPitch", () => {
  it("offers the partner what the sender gives, with the server's need", () => {
    const idea = buildAnalyzerIdea({ sendAssets: [player({ name: "Sam Rivers", position: "RB", score: 5000 }), pick()], receiveAssets: [player({ name: "Cole Hart", position: "WR", score: 3000 })], verdict, partnerName: "Harbor Foxes" });
    expect(ideaPitch({ ...idea, partner_fit_reason: "Fills their RB hole" })).toEqual({
      headline: "Get Sam Rivers and a 2028 Round 1 pick",
      lines: ["Fills your need at RB: Sam Rivers", "You gain 2,900 in value", "Adds a 2028 Round 1 pick"],
    });
  });
});
