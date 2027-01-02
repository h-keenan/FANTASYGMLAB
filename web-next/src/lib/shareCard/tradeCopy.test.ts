import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { TRADE_VALUE_BANDS } from "@/lib/tradeValueBands.generated";

import { TRADE_SHARE_COPY, tradeValueLine, tradeVerdictTitle } from "./tradeCopy";

function block(source: string): string {
  const start = source.indexOf("// BEGIN TRADE_SHARE_COPY");
  const end = source.indexOf("// END TRADE_SHARE_COPY");
  return source.slice(start, end);
}

describe("trade share card copy", () => {
  it("speaks as the sender: I get, I send", () => {
    expect(TRADE_SHARE_COPY.get).toBe("I get");
    expect(TRADE_SHARE_COPY.send).toBe("I send");
    expect(TRADE_SHARE_COPY.pitchGet).toBe(TRADE_SHARE_COPY.get);
    expect(TRADE_SHARE_COPY.pitchSend).toBe(TRADE_SHARE_COPY.send);
  });

  it("titles every band the server sends in plain words, and calls only the Fair band fair", () => {
    const badges = new Set(TRADE_VALUE_BANDS.map((band) => band.badge));
    expect([...badges].sort()).toEqual(["Fair", "Favorable", "Major Overpay", "Slight Overpay"]);
    const titles = Object.fromEntries([...badges].map((badge) => [badge, tradeVerdictTitle(badge, badge === "Favorable" ? 900 : badge === "Fair" ? 100 : -300)]));
    expect(titles).toEqual({ Favorable: "Good trade for me", Fair: "Fair trade", "Slight Overpay": "Slight overpay", "Major Overpay": "Big overpay" });
    for (const [badge, title] of Object.entries(titles)) if (badge !== "Fair") expect(title.toLowerCase()).not.toContain("fair");
    // Unknown or missing bands, and a favorable band that disagrees with the gain, stay neutral.
    expect(tradeVerdictTitle("", 100)).toBe("Trade idea");
    expect(tradeVerdictTitle("Mystery", 100)).toBe("Trade idea");
    expect(tradeVerdictTitle("Favorable", -5)).toBe("Trade idea");
  });

  it("words the value line from my side", () => {
    expect(tradeValueLine(400)).toBe("+400 value for me");
    expect(tradeValueLine(-1250)).toBe("-1,250 value for me");
    expect(tradeValueLine(0)).toBe("Even value");
  });

  it("stays byte-identical to mobile's copy", () => {
    const web = readFileSync(path.resolve(__dirname, "tradeCopy.ts"), "utf8");
    const mobile = readFileSync(path.resolve(__dirname, "../../../../mobile/src/lib/tradeShareCopy.ts"), "utf8");
    expect(block(mobile)).toBe(block(web));
    expect(block(web)).toContain("TRADE_SHARE_COPY");
  });
});
